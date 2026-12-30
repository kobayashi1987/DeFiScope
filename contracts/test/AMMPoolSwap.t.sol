// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CallbackToken} from "./helpers/CallbackToken.sol";
import {AMMPool} from "../src/AMMPool.sol";
import {DemoToken} from "../src/DemoToken.sol";

/// @dev Test-only fault: debit the full amount but divert one unit from the recipient.
contract ShortCreditToken is DemoToken {
    address private diversion;

    constructor(uint256 supply) DemoToken("Short credit", "SHORT", supply, msg.sender) {}

    function enableFault(address recipient) external {
        diversion = recipient;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (diversion != address(0) && value > 0) {
            super._update(from, diversion, 1);
            --value;
        }
        super._update(from, to, value);
    }
}

contract AMMPoolSwapTest is Test {
    uint256 private constant U = 1e18;
    uint256 private constant M = type(uint112).max;
    address private constant LP = address(0xA11CE);
    address private constant TRADER = address(0xB0B);
    address private constant OTHER = address(0xCAFE);
    DemoToken private a;
    DemoToken private b;
    AMMPool private pool;

    struct State {
        uint256 reserveA;
        uint256 reserveB;
        uint256 poolA;
        uint256 poolB;
        uint256 traderA;
        uint256 traderB;
        uint256 allowanceA;
        uint256 allowanceB;
        bytes32 lpState;
        bytes32 otherState;
    }

    function setUp() public {
        a = new DemoToken("Demo A", "DEMO-A", 4 * M, address(this));
        b = new DemoToken("Demo B", "DEMO-B", 4 * M, address(this));
        pool = new AMMPool(address(a), address(b));
    }

    function fund(uint256 x, uint256 y) private {
        uint256 surplusA = a.balanceOf(address(pool));
        uint256 surplusB = b.balanceOf(address(pool));
        assertTrue(a.transfer(LP, x));
        assertTrue(b.transfer(LP, y));
        vm.startPrank(LP);
        assertTrue(a.approve(address(pool), x));
        assertTrue(b.approve(address(pool), y));
        uint256 s = pool.addLiquidity(x, y, 1, block.timestamp);
        assertTrue(pool.approve(TRADER, 7));
        vm.stopPrank();
        assertEq(pool.totalSupply(), s);
        assertEq(pool.balanceOf(LP), s);
        assertLe(s * s, x * y);
        assertGt((s + 1) * (s + 1), x * y);
        (uint256 ra, uint256 rb) = pool.getReserves();
        assertEq(ra, x);
        assertEq(rb, y);
        assertEq(a.balanceOf(address(pool)), x + surplusA);
        assertEq(b.balanceOf(address(pool)), y + surplusB);
    }

    function prepare(DemoToken input, uint256 amount) private {
        assertTrue(input.transfer(TRADER, amount));
        vm.prank(TRADER);
        assertTrue(input.approve(address(pool), amount + 1));
    }

    function snapshot() private view returns (State memory s) {
        (s.reserveA, s.reserveB) = pool.getReserves();
        s.poolA = a.balanceOf(address(pool));
        s.poolB = b.balanceOf(address(pool));
        s.traderA = a.balanceOf(TRADER);
        s.traderB = b.balanceOf(TRADER);
        s.allowanceA = a.allowance(TRADER, address(pool));
        s.allowanceB = b.allowance(TRADER, address(pool));
        s.otherState = keccak256(
            abi.encode(
                a.balanceOf(OTHER),
                b.balanceOf(OTHER),
                pool.balanceOf(OTHER),
                a.allowance(OTHER, address(pool)),
                b.allowance(OTHER, address(pool)),
                pool.allowance(OTHER, address(pool))
            )
        );
        s.lpState = keccak256(
            abi.encode(
                pool.totalSupply(),
                pool.balanceOf(LP),
                pool.balanceOf(TRADER),
                pool.allowance(LP, TRADER),
                pool.allowance(TRADER, address(pool)),
                a.balanceOf(LP),
                b.balanceOf(LP),
                a.allowance(LP, address(pool)),
                b.allowance(LP, address(pool))
            )
        );
    }

    // Independent ceiling calculation for the remaining output reserve.
    function referenceOut(uint256 x, uint256 y, uint256 d) private pure returns (uint256) {
        uint256 den = 1000 * x + 997 * d;
        uint256 n = 1000 * x * y;
        return y - n / den - (n % den == 0 ? 0 : 1);
    }

    function checkEvent(Vm.Log[] memory logs, address input, uint256 d, uint256 q) private view {
        uint256 count;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(pool)) continue;
            ++count;
            assertEq(logs[i].topics.length, 3);
            assertEq(logs[i].topics[0], keccak256("Swap(address,address,uint256,uint256)"));
            assertEq(logs[i].topics[1], bytes32(uint256(uint160(TRADER))));
            assertEq(logs[i].topics[2], bytes32(uint256(uint160(input))));
            assertEq(logs[i].data, abi.encode(d, q));
        }
        assertEq(count, 1);
    }

    function swap(DemoToken input, uint256 d, uint256 q) private {
        prepare(input, d);
        execute(input, d, q, q);
    }

    function execute(DemoToken input, uint256 d, uint256 q, uint256 minimum) private {
        State memory expected = snapshot();
        bool forward = address(input) == address(a);
        (uint256 x, uint256 y) =
            forward ? (expected.reserveA, expected.reserveB) : (expected.reserveB, expected.reserveA);
        assertEq(referenceOut(x, y, d), q);
        assertEq(pool.quoteSwap(address(input), d), q);
        vm.recordLogs();
        vm.prank(TRADER);
        assertEq(pool.swapExactIn(address(input), d, minimum, block.timestamp), q);
        checkEvent(vm.getRecordedLogs(), address(input), d, q);

        if (forward) {
            expected.reserveA += d;
            expected.reserveB -= q;
            expected.poolA += d;
            expected.poolB -= q;
            expected.traderA -= d;
            expected.traderB += q;
            if (expected.allowanceA != type(uint256).max) expected.allowanceA -= d;
        } else {
            expected.reserveB += d;
            expected.reserveA -= q;
            expected.poolB += d;
            expected.poolA -= q;
            expected.traderB -= d;
            expected.traderA += q;
            if (expected.allowanceB != type(uint256).max) expected.allowanceB -= d;
        }
        State memory actual = snapshot();
        assertEq(abi.encode(actual), abi.encode(expected));
        checkPricing(actual, forward, x, y, d, q);
    }

    function checkPricing(State memory actual, bool forward, uint256 x, uint256 y, uint256 d, uint256 q) private view {
        uint256 denominator = 1000 * x + 997 * d;
        uint256 numerator = 997 * d * y;
        assertGt(q, 0);
        assertLt(q, y);
        assertLe(q * denominator, numerator);
        assertLt(numerator, (q + 1) * denominator);
        (uint256 nextIn, uint256 nextOut) =
            forward ? (actual.reserveA, actual.reserveB) : (actual.reserveB, actual.reserveA);
        assertLe(nextIn, M);
        assertLe(nextOut, M);
        assertGt(nextIn * nextOut, x * y);
        assertGe((1000 * nextIn - 3 * d) * nextOut, 1000 * x * y);
        assertLe(pool.totalSupply() ** 2, nextIn * nextOut);
        assertGe(actual.poolA, actual.reserveA);
        assertGe(actual.poolB, actual.reserveB);
    }

    function test_SC17_SV13_RoundTripAndExit() public {
        fund(1000, 1000);
        swap(a, 100, 90);
        assertEq(a.balanceOf(TRADER), 0);
        assertEq(b.balanceOf(TRADER), 90);
        // Spend only the first swap's proceeds, with no further trader funding.
        vm.prank(TRADER);
        assertTrue(b.approve(address(pool), 90));
        execute(b, 90, 98, 98);
        assertEq(a.balanceOf(TRADER), 98);
        assertEq(b.balanceOf(TRADER), 0);
        (uint256 x, uint256 y) = pool.getReserves();
        assertEq(x, 1002);
        assertEq(y, 1000);
        assertEq(pool.totalSupply(), 1000);
        vm.prank(LP);
        (uint256 u, uint256 v) = pool.removeLiquidity(1000, x, y, block.timestamp);
        assertEq(u, x);
        assertEq(v, y);
        assertEq(a.balanceOf(LP), x);
        assertEq(b.balanceOf(LP), y);
        assertEq(pool.totalSupply(), 0);
        assertEq(a.balanceOf(address(pool)), 0);
        assertEq(b.balanceOf(address(pool)), 0);
    }

    function fuzzTrade(bool forward, uint112 xSeed, uint112 ySeed, uint112 dSeed) private {
        uint256 x = bound(xSeed, 1, M - 1);
        uint256 y = bound(ySeed, 1, M);
        uint256 d = bound(dSeed, 1, M - x);
        if (forward) fund(x, y);
        else fund(y, x);
        donate(7, 11);
        DemoToken input = forward ? a : b;
        uint256 q = referenceOut(x, y, d);
        prepare(input, d);
        if (q == 0) {
            rejectQuoteAndSwap(address(input), d, AMMPool.ZeroOutput.selector);
        } else {
            execute(input, d, q, 1);
        }
        (uint256 ra, uint256 rb) = pool.getReserves();
        assertEq(a.balanceOf(address(pool)) - ra, 7);
        assertEq(b.balanceOf(address(pool)) - rb, 11);
    }

    function testFuzz_SC18_Forward(uint112 x, uint112 y, uint112 d) public {
        fuzzTrade(true, x, y, d);
    }

    function testFuzz_SC18_Reverse(uint112 x, uint112 y, uint112 d) public {
        fuzzTrade(false, x, y, d);
    }

    function test_SC18_DustBothDirectionsPreservesSurplus() public {
        fund(10, 10);
        donate(7, 11);
        prepare(a, 1);
        prepare(b, 1);
        assertEq(referenceOut(10, 10, 1), 0);
        rejectQuoteAndSwap(address(a), 1, AMMPool.ZeroOutput.selector);
        rejectQuoteAndSwap(address(b), 1, AMMPool.ZeroOutput.selector);
    }

    function fuzzBounds(bool forward, uint112 xSeed, uint112 ySeed, uint112 dSeed) private {
        // d >= x and y >= 3 guarantee a nonzero quote for the slippage case.
        uint256 x = bound(xSeed, 1, M / 2);
        uint256 y = bound(ySeed, 3, M);
        uint256 d = bound(dSeed, x, M - x);
        if (forward) fund(x, y);
        else fund(y, x);
        DemoToken input = forward ? a : b;
        prepare(input, M);
        uint256 q = referenceOut(x, y, d);
        assertEq(pool.quoteSwap(address(input), d), q);
        reject(address(input), d, q + 1, block.timestamp, abi.encodeWithSelector(AMMPool.SlippageExceeded.selector));
        rejectQuoteAndSwap(address(input), M - x + 1, AMMPool.AmountTooLarge.selector);
        // Both rejected calls must leave the same approval and a usable guard.
        execute(input, d, q, q);
    }

    function testFuzz_SC19_ForwardBounds(uint112 x, uint112 y, uint112 d) public {
        fuzzBounds(true, x, y, d);
    }

    function testFuzz_SC19_ReverseBounds(uint112 x, uint112 y, uint112 d) public {
        fuzzBounds(false, x, y, d);
    }

    function checkCallback(CallbackToken callback, uint256 count) private view {
        bytes memory guarded = abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(callback.callbacks(), count);
        assertEq(callback.swapError(), guarded);
        assertEq(callback.addError(), guarded);
        assertEq(callback.removeError(), guarded);
        assertEq(pool.balanceOf(address(callback)), 0);
    }

    function test_SC20_BothSwapLegsRejectAllNestedWrites() public {
        CallbackToken callback = new CallbackToken(4 * M);
        b = callback;
        pool = new AMMPool(address(a), address(b));
        fund(1000, 1000);
        callback.arm(pool, false);
        swap(a, 100, 90);
        checkCallback(callback, 1);
        vm.prank(TRADER);
        assertTrue(b.approve(address(pool), 90));
        execute(b, 90, 98, 98);
        checkCallback(callback, 2);
    }

    function test_SC20_CrossAssetDriftRevertsAndGuardRecovers() public {
        CallbackToken callback = new CallbackToken(4 * M);
        b = callback;
        pool = new AMMPool(address(a), address(b));
        fund(1000, 1000);
        assertTrue(a.transfer(address(callback), 1));
        prepare(a, 100);
        prepare(b, 100);
        callback.arm(pool, true);
        bytes memory reason = abi.encodeWithSelector(AMMPool.UnexpectedTransferDelta.selector);
        reject(address(a), 100, 90, block.timestamp, reason);
        reject(address(b), 100, 90, block.timestamp, reason);
        assertEq(a.balanceOf(address(callback)), 1);
        callback.arm(pool, false);
        execute(a, 100, 90, 90);
        checkCallback(callback, 1);
    }

    function test_SC04_SV01_DecimalPrecision() public {
        fund(1000 * U, 1000 * U);
        swap(a, 10 * U, 9_871_580_343_970_612_988);
    }

    function test_SC02_SV02_Forward() public {
        fund(1000, 2000);
        swap(a, 100, 181);
    }

    function test_SC03_SV03_Reverse() public {
        fund(1000, 2000);
        swap(b, 100, 47);
    }

    function test_SC04_SV04_DustRejected() public {
        fund(10, 10);
        prepare(a, 1);
        State memory prior = snapshot();
        assertEq(referenceOut(10, 10, 1), 0);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.quoteSwap(address(a), 1);
        vm.recordLogs();
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        vm.prank(TRADER);
        pool.swapExactIn(address(a), 1, 1, block.timestamp);
        assertEq(vm.getRecordedLogs().length, 0);
        assertEq(abi.encode(snapshot()), abi.encode(prior));
    }

    function test_SC04_SV05_OneUnitOutput() public {
        fund(10, 10);
        swap(a, 2, 1);
    }

    function test_SC04_SV06_NoPrematureFeeRounding() public {
        fund(1, 10);
        swap(a, 1, 4);
    }

    function test_SC08_SV10_ExactMinimum() public {
        fund(1000, 1000);
        swap(a, 100, 90);
    }

    function reject(address input, uint256 d, uint256 minimum, uint256 deadline, bytes memory reason) private {
        State memory prior = snapshot();
        vm.recordLogs();
        vm.expectRevert(reason);
        vm.prank(TRADER);
        pool.swapExactIn(input, d, minimum, deadline);
        // A reverted transfer can appear in the trace. The pool must never reach Swap emission.
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].emitter != address(pool));
        }
        assertEq(abi.encode(snapshot()), abi.encode(prior));
    }

    function rejectQuoteAndSwap(address input, uint256 d, bytes4 reason) private {
        vm.expectRevert(reason);
        pool.quoteSwap(input, d);
        reject(input, d, 1, block.timestamp, abi.encodeWithSelector(reason));
    }

    function test_SC05_SV18_UnsupportedInputs() public {
        fund(1000, 1000);
        DemoToken third = new DemoToken("Third", "THIRD", 100, TRADER);
        vm.prank(TRADER);
        assertTrue(third.approve(address(pool), 100));
        rejectQuoteAndSwap(address(0), 100, AMMPool.InvalidToken.selector);
        rejectQuoteAndSwap(OTHER, 100, AMMPool.InvalidToken.selector);
        rejectQuoteAndSwap(address(pool), 100, AMMPool.InvalidToken.selector);
        rejectQuoteAndSwap(address(third), 100, AMMPool.InvalidToken.selector);
        assertEq(third.balanceOf(TRADER), 100);
        assertEq(third.balanceOf(address(pool)), 0);
        assertEq(third.allowance(TRADER, address(pool)), 100);
    }

    function test_SC06_SV16_EmptyAndDonatedEmpty() public {
        prepare(a, 100);
        rejectQuoteAndSwap(address(a), 100, AMMPool.InsufficientLiquidity.selector);
        donate(7, 11);
        rejectQuoteAndSwap(address(a), 100, AMMPool.InsufficientLiquidity.selector);
    }

    function test_SC07_SV18_InvalidAmounts() public {
        fund(1000, 1000);
        rejectQuoteAndSwap(address(a), 0, AMMPool.InvalidAmount.selector);
        rejectQuoteAndSwap(address(b), type(uint256).max, AMMPool.AmountTooLarge.selector);
    }

    function test_SC07_SV07_SV08_InputCapacity() public {
        fund(M - 1000, M);
        prepare(a, 1001);
        rejectQuoteAndSwap(address(a), 1001, AMMPool.AmountTooLarge.selector);
        execute(a, 1000, 997, 997);
    }

    function test_SC07_SV09_ExtremeRatio() public {
        fund(1, M);
        swap(a, M - 1, M - 2);
    }

    function test_SC08_SV11_SV18_MinimumBounds() public {
        fund(1000, 1000);
        prepare(a, 100);
        assertEq(pool.quoteSwap(address(a), 100), 90);
        reject(address(a), 100, 0, block.timestamp, abi.encodeWithSelector(AMMPool.InvalidAmount.selector));
        bytes memory slippage = abi.encodeWithSelector(AMMPool.SlippageExceeded.selector);
        reject(address(a), 100, 91, block.timestamp, slippage);
        reject(address(a), 100, type(uint256).max, block.timestamp, slippage);
    }

    function test_SC08_SV17_ReviewedMinimum() public {
        fund(1000 * U, 1000 * U);
        prepare(a, 10 * U);
        uint256 q = 9_871_580_343_970_612_988;
        uint256 minimum = q * 9950 / 10000;
        assertEq(minimum, 9_822_222_442_250_759_923);
        execute(a, 10 * U, q, minimum);
    }

    function test_SC09_SV19_DeadlineEquality() public {
        fund(1000, 1000);
        vm.warp(1_800_000_000);
        swap(a, 100, 90);
    }

    function test_SC09_SV19_ExpiredByOneSecond() public {
        fund(1000, 1000);
        prepare(a, 100);
        vm.warp(1_800_000_001);
        reject(address(a), 100, 90, 1_800_000_000, abi.encodeWithSelector(AMMPool.DeadlineExpired.selector));
    }

    function test_SC10_SV12_InterveningTrade() public {
        fund(1000, 1000);
        prepare(a, 100);
        uint256 reviewed = pool.quoteSwap(address(a), 100);
        assertEq(reviewed, 90);
        uint256 minimum = reviewed * 9950 / 10000;
        assertEq(minimum, 89);
        assertTrue(a.transfer(OTHER, 100));
        vm.startPrank(OTHER);
        assertTrue(a.approve(address(pool), 100));
        assertEq(pool.swapExactIn(address(a), 100, 90, block.timestamp), 90);
        vm.stopPrank();
        assertEq(pool.quoteSwap(address(a), 100), 75);
        reject(address(a), 100, minimum, block.timestamp, abi.encodeWithSelector(AMMPool.SlippageExceeded.selector));
        (uint256 x, uint256 y) = pool.getReserves();
        assertEq(x, 1100);
        assertEq(y, 910);
        assertEq(b.balanceOf(OTHER), 90);
    }

    function test_SC11_AllowanceAndBalanceFailures() public {
        fund(1000, 1000);
        assertTrue(a.transfer(TRADER, 100));
        vm.startPrank(TRADER);
        assertTrue(a.approve(address(pool), 99));
        assertTrue(b.approve(address(pool), 100));
        vm.stopPrank();
        reject(
            address(a),
            100,
            90,
            block.timestamp,
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(pool), 99, 100)
        );
        reject(
            address(b),
            100,
            90,
            block.timestamp,
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, TRADER, 0, 100)
        );
    }

    function test_SC12_FiniteAllowanceOnly() public {
        fund(1000, 1000);
        swap(a, 100, 90);
        assertEq(a.allowance(TRADER, address(pool)), 1);
        assertEq(b.allowance(TRADER, address(pool)), 0);
    }

    function test_SC12_InfiniteAllowanceAndUnrelatedApprovals() public {
        fund(1000, 1000);
        assertTrue(b.transfer(TRADER, 100));
        vm.startPrank(TRADER);
        assertTrue(b.approve(address(pool), type(uint256).max));
        assertTrue(a.approve(address(pool), 33));
        assertTrue(pool.approve(address(pool), 17));
        vm.stopPrank();
        execute(b, 100, 90, 90);
    }

    error PayoutBlocked();

    function checkRollback(DemoToken input, DemoToken output) private {
        fund(1000, 1000);
        assertTrue(input.transfer(TRADER, 100));
        vm.prank(TRADER);
        assertTrue(input.approve(address(pool), 100));
        bytes memory payout = abi.encodeCall(IERC20.transfer, (TRADER, 90));
        bytes memory reason = abi.encodeWithSelector(PayoutBlocked.selector);
        vm.mockCallRevert(address(output), payout, reason);
        vm.expectCall(address(input), abi.encodeCall(IERC20.transferFrom, (TRADER, address(pool), 100)));
        vm.expectCall(address(output), payout);
        reject(address(input), 100, 90, block.timestamp, reason);
        assertEq(input.allowance(TRADER, address(pool)), 100);
        assertEq(input.balanceOf(TRADER), 100);
        assertEq(output.balanceOf(TRADER), 0);
        vm.clearMockedCalls();
        // The original finite approval must suffice after the revert.
        execute(input, 100, 90, 90);
        assertEq(input.allowance(TRADER, address(pool)), 0);
    }

    function test_SC13_SV20_ForwardRollback() public {
        checkRollback(a, b);
    }

    function test_SC13_ReverseRollback() public {
        checkRollback(b, a);
    }

    function checkFault(bool onInput, bool reportsSuccess) private {
        fund(1000, 1000);
        prepare(a, 100);
        address token = onInput ? address(a) : address(b);
        bytes memory callData = onInput
            ? abi.encodeCall(IERC20.transferFrom, (TRADER, address(pool), 100))
            : abi.encodeCall(IERC20.transfer, (TRADER, 90));
        vm.mockCall(token, callData, abi.encode(reportsSuccess));
        vm.expectCall(token, callData);
        bytes memory reason = reportsSuccess
            ? abi.encodeWithSelector(AMMPool.UnexpectedTransferDelta.selector)
            : abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, token);
        reject(address(a), 100, 90, block.timestamp, reason);
    }

    function test_SC14_FalseInput() public {
        checkFault(true, false);
    }

    function test_SC14_FalseOutput() public {
        checkFault(false, false);
    }

    function test_SC14_NoOpInput() public {
        checkFault(true, true);
    }

    function test_SC14_NoOpOutput() public {
        checkFault(false, true);
    }

    function test_SC14_ShortCreditOnEitherLeg() public {
        ShortCreditToken faulty = new ShortCreditToken(4 * M);
        b = faulty;
        pool = new AMMPool(address(a), address(b));
        fund(1000, 1000);
        prepare(a, 100);
        prepare(b, 100);
        faulty.enableFault(OTHER);
        bytes memory reason = abi.encodeWithSelector(AMMPool.UnexpectedTransferDelta.selector);
        reject(address(b), 100, 90, block.timestamp, reason);
        reject(address(a), 100, 90, block.timestamp, reason);
        assertEq(b.balanceOf(OTHER), 0);
    }

    function checkDeficit(DemoToken token) private {
        fund(1000, 1000);
        prepare(a, 100);
        prepare(b, 100);
        // Test-only impersonation creates a real one-unit shortfall without changing accounting.
        vm.prank(address(pool));
        assertTrue(token.transfer(OTHER, 1));
        assertEq(token.balanceOf(address(pool)), 999);
        (uint256 x, uint256 y) = pool.getReserves();
        assertEq(x, 1000);
        assertEq(y, 1000);
        rejectQuoteAndSwap(address(a), 100, AMMPool.InsufficientReserveCoverage.selector);
        rejectQuoteAndSwap(address(b), 100, AMMPool.InsufficientReserveCoverage.selector);
    }

    function test_SC15_SV21_DeficitB() public {
        checkDeficit(b);
    }

    function test_SC15_DeficitA() public {
        checkDeficit(a);
    }

    function donate(uint256 x, uint256 y) private {
        assertTrue(a.transfer(address(pool), x));
        assertTrue(b.transfer(address(pool), y));
    }

    function test_SC16_SV14_SV15_DonationAndFullExit() public {
        fund(1000, 1000);
        assertEq(pool.quoteSwap(address(a), 100), 90);
        donate(7, 11);
        swap(a, 100, 90);
        assertEq(a.balanceOf(address(pool)), 1107);
        assertEq(b.balanceOf(address(pool)), 921);
        vm.prank(LP);
        (uint256 paidA, uint256 paidB) = pool.removeLiquidity(1000, 1100, 910, block.timestamp);
        assertEq(paidA, 1100);
        assertEq(paidB, 910);
        assertEq(a.balanceOf(LP), 1100);
        assertEq(b.balanceOf(LP), 910);
        (uint256 x, uint256 y) = pool.getReserves();
        assertEq(x, 0);
        assertEq(y, 0);
        assertEq(pool.totalSupply(), 0);
        assertEq(a.balanceOf(address(pool)), 7);
        assertEq(b.balanceOf(address(pool)), 11);
    }

    function test_SC16_PreInitAndBetweenTrades() public {
        donate(M, 11);
        fund(1000, 1000);
        swap(a, 100, 90);
        donate(7, 13);
        swap(a, 100, 75);
        assertEq(a.balanceOf(address(pool)), M + 7 + 1200);
        assertEq(b.balanceOf(address(pool)), 24 + 835);
    }
}
