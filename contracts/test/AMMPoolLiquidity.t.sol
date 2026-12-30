// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {AMMPool} from "../src/AMMPool.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {CallbackToken} from "./helpers/CallbackToken.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract AMMPoolLiquidityTest is Test {
    uint256 private constant U = 1e18;
    uint256 private constant M = type(uint112).max;
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    DemoToken private a;
    DemoToken private b;
    AMMPool private pool;

    function setUp() public {
        initialize(new DemoToken("Demo B", "DEMO-B", 4 * M, address(this)));
    }

    function initialize(DemoToken tokenB) private {
        a = new DemoToken("Demo A", "DEMO-A", 4 * M, address(this));
        b = tokenB;
        pool = new AMMPool(address(a), address(b));
        for (uint256 i; i < 2; ++i) {
            address user = i == 0 ? ALICE : BOB;
            assertTrue(a.transfer(user, M));
            assertTrue(b.transfer(user, M));
            vm.startPrank(user);
            assertTrue(a.approve(address(pool), M));
            assertTrue(b.approve(address(pool), M));
            vm.stopPrank();
        }
    }

    function checkPool(uint256 x, uint256 y, uint256 supply) private view {
        (uint256 ra, uint256 rb) = pool.getReserves();
        assertEq(ra, x);
        assertEq(rb, y);
        assertEq(pool.totalSupply(), supply);
        assertLe(x, M);
        assertLe(y, M);
        assertLe(supply, M);
        assertLe(supply * supply, x * y);
        assertEq(pool.balanceOf(ALICE) + pool.balanceOf(BOB), supply);
        assertGe(a.balanceOf(address(pool)), x);
        assertGe(b.balanceOf(address(pool)), y);
    }

    struct ProviderState {
        uint256 tokenA;
        uint256 tokenB;
        uint256 allowanceA;
        uint256 allowanceB;
        uint256 shares;
    }

    function account(address user) private view returns (ProviderState memory) {
        return ProviderState(
            a.balanceOf(user),
            b.balanceOf(user),
            a.allowance(user, address(pool)),
            b.allowance(user, address(pool)),
            pool.balanceOf(user)
        );
    }

    function deposit(address user, uint256 x, uint256 y, uint256 expected) private {
        ProviderState memory prior = account(user);
        uint256 supply = pool.totalSupply();
        (uint256 ra, uint256 rb) = pool.getReserves();
        uint256 poolA = a.balanceOf(address(pool));
        uint256 poolB = b.balanceOf(address(pool));
        assertEq(pool.previewAddLiquidity(x, y), expected);
        vm.expectEmit(true, true, false, true, address(pool));
        emit IERC20.Transfer(address(0), user, expected);
        vm.expectEmit(true, false, false, true, address(pool));
        emit AMMPool.LiquidityAdded(user, x, y, expected);
        vm.prank(user);
        assertEq(pool.addLiquidity(x, y, expected, block.timestamp), expected);
        checkPool(ra + x, rb + y, supply + expected);
        assertEq(pool.balanceOf(user), prior.shares + expected);
        assertEq(a.balanceOf(address(pool)), poolA + x);
        assertEq(b.balanceOf(address(pool)), poolB + y);
        assertEq(a.balanceOf(user), prior.tokenA - x);
        assertEq(b.balanceOf(user), prior.tokenB - y);
        assertEq(a.allowance(user, address(pool)), prior.allowanceA - x);
        assertEq(b.allowance(user, address(pool)), prior.allowanceB - y);
    }

    function snapshot() private view returns (bytes32) {
        (uint256 x, uint256 y) = pool.getReserves();
        return keccak256(
            abi.encode(
                x,
                y,
                pool.totalSupply(),
                account(ALICE),
                account(BOB),
                pool.allowance(ALICE, BOB),
                pool.allowance(BOB, ALICE),
                pool.allowance(ALICE, address(pool)),
                pool.allowance(BOB, address(pool)),
                a.balanceOf(address(pool)),
                b.balanceOf(address(pool))
            )
        );
    }

    function reject(uint256 x, uint256 y, uint256 minimum, uint256 deadline, bytes4 reason) private {
        bytes32 beforeCall = snapshot();
        vm.expectRevert(reason);
        vm.prank(BOB);
        pool.addLiquidity(x, y, minimum, deadline);
        assertEq(snapshot(), beforeCall);
    }

    function test_LB01_LB02_TwoProviders() public {
        deposit(ALICE, 1000 * U, 1000 * U, 1000 * U);
        deposit(BOB, 100 * U, 100 * U, 100 * U);
        assertEq(pool.balanceOf(ALICE), 1000 * U);
        checkPool(1100 * U, 1100 * U, 1100 * U);
    }

    function test_LB03_RoundedDeposit() public {
        deposit(ALICE, 3, 5, 3);
        reject(2, 3, 1, block.timestamp, AMMPool.InvalidLiquidityRatio.selector);
        reject(2, 5, 1, block.timestamp, AMMPool.InvalidLiquidityRatio.selector);
        deposit(BOB, 2, 4, 2);
        checkPool(5, 9, 5);
    }

    function test_LB04_InvalidAmounts() public {
        reject(0, 1, 1, block.timestamp, AMMPool.InvalidAmount.selector);
        reject(1, 0, 1, block.timestamp, AMMPool.InvalidAmount.selector);
        reject(type(uint256).max, 1, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
        reject(1, type(uint256).max, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
    }

    function test_LB05_ExactCap() public {
        deposit(ALICE, M - 1000, M - 1000, M - 1000);
        deposit(ALICE, 1000, 1000, 1000);
        reject(1, 1, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
    }

    function test_LB05_RequiredBCapacity() public {
        deposit(ALICE, M - 10, M - 1, M - 6);
        reject(1, 1, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
        reject(1, 2, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
    }

    function test_LB06_MinimumAndDeadline() public {
        vm.warp(100);
        reject(3, 5, 0, 100, AMMPool.InvalidAmount.selector);
        reject(3, 5, 4, 100, AMMPool.SlippageExceeded.selector);
        reject(3, 5, 3, 99, AMMPool.DeadlineExpired.selector);
        deposit(ALICE, 3, 5, 3);
        reject(2, 4, 3, 100, AMMPool.SlippageExceeded.selector);
        deposit(BOB, 2, 4, 2);
    }

    function test_LB12_DonationBeforeInit() public {
        assertTrue(a.transfer(address(pool), 7));
        assertTrue(b.transfer(address(pool), 11));
        deposit(ALICE, 3, 5, 3);
        assertEq(a.balanceOf(address(pool)), 10);
        assertEq(b.balanceOf(address(pool)), 16);
    }

    function test_LB12_PhysicalSurplusAboveCap() public {
        assertTrue(a.transfer(address(pool), M + 1));
        deposit(ALICE, 3, 5, 3);
        deposit(BOB, 2, 4, 2);
        assertEq(a.balanceOf(address(pool)), M + 6);
    }

    function test_LB07_SecondLegAllowanceRollback() public {
        deposit(ALICE, 1000, 1000, 1000);
        vm.startPrank(BOB);
        assertTrue(a.approve(address(pool), 123));
        assertTrue(b.approve(address(pool), 99));
        vm.stopPrank();
        bytes32 beforeCall = snapshot();
        vm.expectCall(address(a), abi.encodeCall(IERC20.transferFrom, (BOB, address(pool), 100)));
        vm.expectCall(address(b), abi.encodeCall(IERC20.transferFrom, (BOB, address(pool), 100)));
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(pool), 99, 100)
        );
        vm.prank(BOB);
        pool.addLiquidity(100, 100, 100, block.timestamp);
        assertEq(snapshot(), beforeCall);
        assertEq(a.allowance(BOB, address(pool)), 123);
        assertEq(b.allowance(BOB, address(pool)), 99);
    }

    function test_LB07_SecondLegBalanceRollback() public {
        vm.prank(BOB);
        assertTrue(b.transfer(ALICE, M - 2));
        bytes32 beforeCall = snapshot();
        vm.expectCall(address(a), abi.encodeCall(IERC20.transferFrom, (BOB, address(pool), 3)));
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, BOB, 2, 5));
        vm.prank(BOB);
        pool.addLiquidity(3, 5, 3, block.timestamp);
        assertEq(snapshot(), beforeCall);
    }

    function test_LB07_FirstLegAllowanceAndBalance() public {
        vm.prank(BOB);
        assertTrue(a.approve(address(pool), 2));
        bytes32 beforeCall = snapshot();
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(pool), 2, 3));
        vm.prank(BOB);
        pool.addLiquidity(3, 5, 3, block.timestamp);
        assertEq(snapshot(), beforeCall);
        vm.startPrank(BOB);
        assertTrue(a.approve(address(pool), 3));
        assertTrue(a.transfer(ALICE, M - 2));
        vm.stopPrank();
        beforeCall = snapshot();
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, BOB, 2, 3));
        vm.prank(BOB);
        pool.addLiquidity(3, 5, 3, block.timestamp);
        assertEq(snapshot(), beforeCall);
    }

    function withdraw(address user, uint256 shares, uint256 expectedA, uint256 expectedB) private {
        ProviderState memory prior = account(user);
        ProviderState memory backing = account(address(pool));
        uint256 supply = pool.totalSupply();
        (uint256 x, uint256 y) = pool.getReserves();
        (uint256 previewA, uint256 previewB) = pool.previewRemoveLiquidity(shares);
        assertEq(previewA, expectedA);
        assertEq(previewB, expectedB);
        assertEq(pool.allowance(user, address(pool)), 0);

        vm.expectEmit(true, true, false, true, address(pool));
        emit IERC20.Transfer(user, address(0), shares);
        vm.expectEmit(true, true, false, true, address(a));
        emit IERC20.Transfer(address(pool), user, expectedA);
        vm.expectEmit(true, true, false, true, address(b));
        emit IERC20.Transfer(address(pool), user, expectedB);
        vm.expectEmit(true, false, false, true, address(pool));
        emit AMMPool.LiquidityRemoved(user, expectedA, expectedB, shares);
        vm.prank(user);
        (uint256 paidA, uint256 paidB) = pool.removeLiquidity(shares, expectedA, expectedB, block.timestamp);
        assertEq(paidA, expectedA);
        assertEq(paidB, expectedB);
        checkPool(x - paidA, y - paidB, supply - shares);
        assertEq(pool.balanceOf(user), prior.shares - shares);
        assertEq(a.balanceOf(user), prior.tokenA + paidA);
        assertEq(b.balanceOf(user), prior.tokenB + paidB);
        assertEq(a.balanceOf(address(pool)), backing.tokenA - paidA);
        assertEq(b.balanceOf(address(pool)), backing.tokenB - paidB);
        assertEq(a.allowance(user, address(pool)), prior.allowanceA);
        assertEq(b.allowance(user, address(pool)), prior.allowanceB);
    }

    function rejectWithdrawal(address user, uint256 shares, uint256 minA, uint256 minB, uint256 deadline, bytes4 reason)
        private
    {
        bytes32 beforeCall = snapshot();
        vm.expectRevert(reason);
        vm.prank(user);
        pool.removeLiquidity(shares, minA, minB, deadline);
        assertEq(snapshot(), beforeCall);
    }

    function test_LB08_SecondProviderExit() public {
        deposit(ALICE, 1000 * U, 1000 * U, 1000 * U);
        deposit(BOB, 100 * U, 100 * U, 100 * U);
        withdraw(BOB, 100 * U, 100 * U, 100 * U);
        checkPool(1000 * U, 1000 * U, 1000 * U);
        assertEq(pool.balanceOf(ALICE), 1000 * U);
        assertEq(pool.balanceOf(BOB), 0);
    }

    function test_LB03_LB08_RoundingRemainsForFinalHolder() public {
        deposit(ALICE, 3, 5, 3);
        deposit(BOB, 2, 4, 2);
        withdraw(BOB, 2, 2, 3);
        checkPool(3, 6, 3);
        withdraw(ALICE, 3, 3, 6);
        checkPool(0, 0, 0);
    }

    function test_LB09_AllowanceDoesNotGrantRedemptionButTransferDoes() public {
        deposit(ALICE, 1000 * U, 1000 * U, 1000 * U);
        vm.prank(ALICE);
        assertTrue(pool.approve(BOB, U));
        rejectWithdrawal(BOB, U, 1, 1, block.timestamp, AMMPool.InvalidShares.selector);
        assertEq(pool.allowance(ALICE, BOB), U);
        vm.prank(ALICE);
        assertTrue(pool.transfer(BOB, U));
        rejectWithdrawal(ALICE, 1000 * U, 1, 1, block.timestamp, AMMPool.InvalidShares.selector);
        withdraw(BOB, U, U, U);
        assertEq(pool.allowance(ALICE, BOB), U);
        assertEq(pool.balanceOf(ALICE), 999 * U);
    }

    function test_LB09_EmptyZeroExcessAndDust() public {
        rejectWithdrawal(ALICE, 1, 1, 1, block.timestamp, AMMPool.InsufficientLiquidity.selector);
        deposit(ALICE, 1, 4, 2);
        rejectWithdrawal(ALICE, 0, 1, 1, block.timestamp, AMMPool.InvalidShares.selector);
        rejectWithdrawal(ALICE, 3, 1, 1, block.timestamp, AMMPool.InvalidShares.selector);
        rejectWithdrawal(ALICE, type(uint256).max, 1, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
        rejectWithdrawal(ALICE, 1, 1, 1, block.timestamp, AMMPool.ZeroOutput.selector);
        withdraw(ALICE, 2, 1, 4);
        deposit(ALICE, 4, 1, 2);
        rejectWithdrawal(ALICE, 1, 1, 1, block.timestamp, AMMPool.ZeroOutput.selector);
    }

    function test_LB10_MinimaAndDeadline() public {
        vm.warp(100);
        deposit(ALICE, 4, 9, 6);
        rejectWithdrawal(ALICE, 3, 0, 4, 100, AMMPool.InvalidAmount.selector);
        rejectWithdrawal(ALICE, 3, 2, 0, 100, AMMPool.InvalidAmount.selector);
        rejectWithdrawal(ALICE, 3, 3, 4, 100, AMMPool.SlippageExceeded.selector);
        rejectWithdrawal(ALICE, 3, 2, 5, 100, AMMPool.SlippageExceeded.selector);
        rejectWithdrawal(ALICE, 3, 2, 4, 99, AMMPool.DeadlineExpired.selector);
        withdraw(ALICE, 3, 2, 4);
        checkPool(2, 5, 3);
    }

    function test_LB11_CapFullExitAndReinitialize() public {
        deposit(ALICE, M - 1000, M - 1000, M - 1000);
        deposit(ALICE, 1000, 1000, 1000);
        reject(1, 1, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
        withdraw(ALICE, M, M, M);
        checkPool(0, 0, 0);
        assertEq(a.balanceOf(address(pool)), 0);
        assertEq(b.balanceOf(address(pool)), 0);
        deposit(BOB, 4, 9, 6);
    }

    function test_LB12_DonationSurvivesFullExitAndReinitialization() public {
        assertTrue(a.transfer(address(pool), 7));
        assertTrue(b.transfer(address(pool), 11));
        deposit(ALICE, 3, 5, 3);
        withdraw(ALICE, 3, 3, 5);
        checkPool(0, 0, 0);
        assertEq(a.balanceOf(address(pool)), 7);
        assertEq(b.balanceOf(address(pool)), 11);
        deposit(BOB, 4, 9, 6);
        assertEq(a.balanceOf(address(pool)), 11);
        assertEq(b.balanceOf(address(pool)), 20);
    }

    function test_LB12_FundedDonationAndPartialExit() public {
        deposit(ALICE, 1000 * U, 1000 * U, 1000 * U);
        uint256 mintBefore = pool.previewAddLiquidity(100 * U, 100 * U);
        (uint256 outA, uint256 outB) = pool.previewRemoveLiquidity(100 * U);
        assertTrue(a.transfer(address(pool), 7));
        assertTrue(b.transfer(address(pool), 11));
        checkPool(1000 * U, 1000 * U, 1000 * U);
        assertEq(pool.previewAddLiquidity(100 * U, 100 * U), mintBefore);
        assertEq(mintBefore, 100 * U);
        assertEq(outA, 100 * U);
        assertEq(outB, 100 * U);
        withdraw(ALICE, 100 * U, 100 * U, 100 * U);
        withdraw(ALICE, 900 * U, 900 * U, 900 * U);
        assertEq(a.balanceOf(address(pool)), 7);
        assertEq(b.balanceOf(address(pool)), 11);
    }

    function test_LB19_FundedSwapPreservesLP() public {
        deposit(ALICE, 1000, 1000, 1000);
        vm.prank(BOB);
        assertEq(pool.swapExactIn(address(a), 100, 90, block.timestamp), 90);
        checkPool(1100, 910, 1000);
        assertEq(pool.balanceOf(ALICE), 1000);
        assertEq(pool.balanceOf(BOB), 0);
    }

    function test_LB04_StaleRatio() public {
        deposit(ALICE, 3, 5, 3);
        assertEq(pool.previewAddLiquidity(3, 5), 3);
        deposit(ALICE, 2, 4, 2);
        // At (5,9) the same A now requires ceil(27/5) = 6 B.
        reject(3, 5, 3, block.timestamp, AMMPool.InvalidLiquidityRatio.selector);
    }

    function test_LB05_ReserveAOnlyAboveCap() public {
        deposit(ALICE, M - 1, M - 10, M - 6);
        reject(2, 2, 1, block.timestamp, AMMPool.AmountTooLarge.selector);
    }

    function test_LB06_StaleSharesAtSameRatio() public {
        deposit(ALICE, 2, 6, 3);
        uint256 minimum = pool.previewAddLiquidity(2, 6);
        assertEq(minimum, 3);
        deposit(ALICE, 1, 3, 1);
        assertEq(pool.previewAddLiquidity(2, 6), 2);
        reject(2, 6, minimum, block.timestamp, AMMPool.SlippageExceeded.selector);
    }

    function test_LB13_DeficitOnEitherSide() public {
        deposit(ALICE, 100, 100, 100);
        for (uint256 i; i < 2; ++i) {
            address token = i == 0 ? address(a) : address(b);
            // Only the pool's reported backing is altered. Accounting stays at (100,100).
            vm.mockCall(token, abi.encodeCall(IERC20.balanceOf, (address(pool))), abi.encode(uint256(99)));
            assertEq(IERC20(token).balanceOf(address(pool)), 99);
            reject(10, 10, 1, block.timestamp, AMMPool.InsufficientReserveCoverage.selector);
            rejectWithdrawal(ALICE, 10, 1, 1, block.timestamp, AMMPool.InsufficientReserveCoverage.selector);
            vm.clearMockedCalls();
            checkPool(100, 100, 100);
        }
    }

    error PayoutBlocked();

    function test_LB14_FirstPayoutFailure() public {
        deposit(ALICE, 4, 9, 6);
        bytes memory payout = abi.encodeCall(IERC20.transfer, (ALICE, 2));
        vm.mockCallRevert(address(a), payout, abi.encodeWithSelector(PayoutBlocked.selector));
        vm.expectCall(address(a), payout);
        vm.expectCall(address(b), abi.encodeCall(IERC20.transfer, (ALICE, 4)), 0);
        rejectWithdrawal(ALICE, 3, 2, 4, block.timestamp, PayoutBlocked.selector);
    }

    function test_LB14_LV19_SecondPayoutRollsBackBurnAndFirstPayout() public {
        deposit(ALICE, 4, 9, 6);
        bytes memory payoutB = abi.encodeCall(IERC20.transfer, (ALICE, 4));
        vm.mockCallRevert(address(b), payoutB, abi.encodeWithSelector(PayoutBlocked.selector));
        vm.expectCall(address(a), abi.encodeCall(IERC20.transfer, (ALICE, 2)));
        vm.expectCall(address(b), payoutB);
        rejectWithdrawal(ALICE, 3, 2, 4, block.timestamp, PayoutBlocked.selector);
        vm.clearMockedCalls();
        withdraw(ALICE, 3, 2, 4);
    }

    function test_LB15_FalseReturnOnPayout() public {
        deposit(ALICE, 4, 9, 6);
        bytes32 prior = snapshot();
        vm.mockCall(address(b), abi.encodeCall(IERC20.transfer, (ALICE, 4)), abi.encode(false));
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(b)));
        vm.prank(ALICE);
        pool.removeLiquidity(3, 2, 4, block.timestamp);
        assertEq(snapshot(), prior);
    }

    function test_LB15_SuccessWithoutMovement() public {
        deposit(ALICE, 100, 100, 100);
        vm.mockCall(address(b), abi.encodeCall(IERC20.transferFrom, (BOB, address(pool), 10)), abi.encode(true));
        reject(10, 10, 10, block.timestamp, AMMPool.UnexpectedTransferDelta.selector);
        vm.mockCall(address(a), abi.encodeCall(IERC20.transfer, (ALICE, 10)), abi.encode(true));
        rejectWithdrawal(ALICE, 10, 10, 10, block.timestamp, AMMPool.UnexpectedTransferDelta.selector);
    }

    function test_LB15_SecondLegDisturbsFirstAsset() public {
        CallbackToken callback = new CallbackToken(4 * M);
        initialize(callback);
        deposit(ALICE, 100, 100, 100);
        assertTrue(a.transfer(address(callback), 1));
        callback.arm(pool, true);
        reject(10, 10, 1, block.timestamp, AMMPool.UnexpectedTransferDelta.selector);
        rejectWithdrawal(ALICE, 10, 1, 1, block.timestamp, AMMPool.UnexpectedTransferDelta.selector);
        assertEq(a.balanceOf(address(callback)), 1);
    }

    function test_LB16_SC20_CrossFunctionCallbacks() public {
        CallbackToken callback = new CallbackToken(4 * M);
        initialize(callback);
        deposit(ALICE, 100, 100, 100);
        callback.arm(pool, false);
        deposit(BOB, 20, 20, 20);
        assertEq(callback.callbacks(), 1);
        assertEq(callback.swapError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(callback.addError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(callback.removeError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        withdraw(ALICE, 25, 25, 25);
        assertEq(callback.callbacks(), 2);
        assertEq(callback.swapError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(callback.addError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(callback.removeError(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(pool.balanceOf(address(callback)), 0);
    }

    function test_LB18_FundedObserver() public {
        deposit(ALICE, 1000, 2000, 1414);
        assertEq(pool.balanceOf(BOB), 0);
        vm.startPrank(BOB);
        assertEq(pool.quoteSwap(address(a), 100), 181);
        assertEq(pool.quoteSwap(address(b), 100), 47);
        assertEq(pool.previewAddLiquidity(500, 1000), 707);
        (uint256 u, uint256 v) = pool.previewRemoveLiquidity(707);
        assertEq(u, 500);
        assertEq(v, 1000);
        vm.stopPrank();
        rejectWithdrawal(BOB, 707, u, v, block.timestamp, AMMPool.InvalidShares.selector);
    }

    function test_SC22_PostSwapLiquidityLifecycle() public {
        deposit(ALICE, 1000, 1000, 1000);
        assertTrue(a.transfer(address(pool), 7));
        assertTrue(b.transfer(address(pool), 11));
        assertTrue(a.approve(address(pool), 100));
        assertEq(pool.swapExactIn(address(a), 100, 90, block.timestamp), 90);
        checkPool(1100, 910, 1000);

        // The new ratio requires ceil(11 * 910 / 1100) = 10, not the old 11.
        reject(11, 11, 1, block.timestamp, AMMPool.InvalidLiquidityRatio.selector);
        deposit(BOB, 11, 10, 10);
        checkPool(1111, 920, 1010);
        withdraw(BOB, 10, 11, 9);
        checkPool(1100, 911, 1000);
        withdraw(ALICE, 1000, 1100, 911);
        checkPool(0, 0, 0);
        assertEq(a.balanceOf(address(pool)), 7);
        assertEq(b.balanceOf(address(pool)), 11);
        deposit(BOB, 4, 9, 6);
        checkPool(4, 9, 6);
        assertEq(a.balanceOf(address(pool)), 11);
        assertEq(b.balanceOf(address(pool)), 20);
    }

    function test_LB20_DelegatedLPTransferPreservesBacking() public {
        deposit(ALICE, 4, 9, 6);
        vm.prank(ALICE);
        assertTrue(pool.approve(BOB, 4));
        vm.prank(BOB);
        assertTrue(pool.transferFrom(ALICE, BOB, 3));
        assertEq(pool.allowance(ALICE, BOB), 1);
        assertEq(pool.balanceOf(ALICE), 3);
        assertEq(pool.balanceOf(BOB), 3);
        checkPool(4, 9, 6);
        assertEq(a.balanceOf(address(pool)), 4);
        assertEq(b.balanceOf(address(pool)), 9);
        withdraw(BOB, 3, 2, 4);
        assertEq(pool.allowance(ALICE, BOB), 1);
    }

    function testFuzz_LB17_InitialMintAndFullExit(uint112 xSeed, uint112 ySeed, uint112 surplus) public {
        uint256 x = bound(xSeed, 1, M);
        uint256 y = bound(ySeed, 1, M);
        assertTrue(a.transfer(address(pool), surplus));
        assertTrue(b.transfer(address(pool), M - surplus));
        uint256 s = pool.previewAddLiquidity(x, y);
        assertLe(s * s, x * y);
        assertGt((s + 1) * (s + 1), x * y);
        deposit(ALICE, x, y, s);
        withdraw(ALICE, s, x, y);
        assertEq(a.balanceOf(address(pool)), surplus);
        assertEq(b.balanceOf(address(pool)), M - surplus);
    }

    function testFuzz_LB17_FundedRoundTrip(uint112 xSeed, uint112 ySeed, uint112 dSeed) public {
        // Bob contributes between one and two times the initial position. Both
        // outputs are positive and every post-deposit quantity is within M.
        uint256 x = bound(xSeed, 1, M / 3);
        uint256 y = bound(ySeed, 1, M / 3);
        uint256 s = pool.previewAddLiquidity(x, y);
        deposit(ALICE, x, y, s);
        uint256 d = bound(dSeed, x, 2 * x);
        uint256 e = (d * y + x - 1) / x;
        assertLt((e - 1) * x, d * y);
        assertGe(e * x, d * y);
        // Canonical B covers the A ratio, so A determines the limiting floor.
        uint256 m = d * s / x;
        assertLe(m * y, e * s);
        assertGt((m + 1) * x, d * s);
        deposit(BOB, d, e, m);
        uint256 u = m * (x + d) / (s + m);
        uint256 v = m * (y + e) / (s + m);
        assertLe(u, d);
        assertLe(v, e);
        withdraw(BOB, m, u, v);
        withdraw(ALICE, s, x + d - u, y + e - v);
    }

    function testFuzz_LB17_PartialExitOrDust(uint112 xSeed, uint112 ySeed, uint112 burnSeed) public {
        uint256 x = bound(xSeed, 2, M);
        uint256 y = bound(ySeed, 2, M);
        uint256 s = pool.previewAddLiquidity(x, y);
        deposit(ALICE, x, y, s);
        uint256 burn = bound(burnSeed, 1, s - 1);
        uint256 u = burn * x / s;
        uint256 v = burn * y / s;
        if (u == 0 || v == 0) {
            rejectWithdrawal(ALICE, burn, 1, 1, block.timestamp, AMMPool.ZeroOutput.selector);
            return;
        }
        assertLt(u, x);
        assertLt(v, y);
        assertGe((x - u) * s, (s - burn) * x);
        assertGe((y - v) * s, (s - burn) * y);
        withdraw(ALICE, burn, u, v);
        withdraw(ALICE, s - burn, x - u, y - v);
    }

    function testFuzz_LB17_InvalidRatioAndDust(uint112 seed) public {
        uint256 n = bound(seed, 2, M / 3);
        deposit(ALICE, 1, n * 2, pool.previewAddLiquidity(1, n * 2));
        rejectWithdrawal(ALICE, 1, 1, 1, block.timestamp, AMMPool.ZeroOutput.selector);
        // Supplied B fits (3n <= M). Canonical B would bring the reserve to 4n.
        bytes4 reason = 4 * n > M ? AMMPool.AmountTooLarge.selector : AMMPool.InvalidLiquidityRatio.selector;
        reject(1, n, 1, block.timestamp, reason);
    }
}
