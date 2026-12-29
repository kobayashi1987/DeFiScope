// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {StdStorage, stdStorage} from "forge-std/StdStorage.sol";
import {AMMPool} from "../src/AMMPool.sol";
import {DemoToken} from "../src/DemoToken.sol";

contract AMMPoolPreviewTest is Test {
    using stdStorage for StdStorage;

    uint256 private constant M = type(uint112).max;
    uint256 private constant U = 1e18;
    address private constant LP = address(0xA11CE);
    DemoToken private a;
    DemoToken private b;
    AMMPool private pool;

    function setUp() public {
        a = new DemoToken("Demo A", "DEMO-A", M, address(this));
        b = new DemoToken("Demo B", "DEMO-B", M, address(this));
        pool = new AMMPool(address(a), address(b));
    }

    // Test-only storage discovery via getters. Separate accounting from backing
    // so malformed states and shortfalls can be simulated independently.
    function setAccounting(uint256 x, uint256 y, uint256 s) private {
        stdstore.target(address(pool)).sig(pool.getReserves.selector).depth(0).checked_write(x);
        stdstore.target(address(pool)).sig(pool.getReserves.selector).depth(1).checked_write(y);
        deal(address(pool), LP, s, true);
        checkAccounting(x, y, s);
    }

    function checkAccounting(uint256 x, uint256 y, uint256 s) private view {
        (uint256 ra, uint256 rb) = pool.getReserves();
        assertEq(ra, x);
        assertEq(rb, y);
        assertEq(pool.totalSupply(), s);
        assertEq(pool.balanceOf(LP), s);
    }

    function fund(uint256 x, uint256 y, uint256 s) private {
        assertTrue(a.transfer(address(pool), x));
        assertTrue(b.transfer(address(pool), y));
        setAccounting(x, y, s);
        assertEq(a.balanceOf(address(pool)), x);
        assertEq(b.balanceOf(address(pool)), y);
    }

    function test_AM01_PairAndMetadata() public view {
        assertEq(pool.tokenA(), address(a));
        assertEq(pool.tokenB(), address(b));
        assertEq(pool.name(), "DeFiScope LP Token");
        assertEq(pool.symbol(), "DSLP");
        assertEq(pool.decimals(), 18);
        assertEq(pool.feeBps(), 30);
        assertEq(pool.maxRaw(), M);
    }

    function invalidPair(address first, address second) private {
        vm.expectRevert(AMMPool.InvalidTokenPair.selector);
        new AMMPool(first, second);
    }

    function test_AM02_InvalidPairs() public {
        invalidPair(address(0), address(b));
        invalidPair(address(a), address(0));
        invalidPair(address(a), address(a));
        invalidPair(LP, address(b));
        invalidPair(address(a), LP);
    }

    function test_AM03_EmptyPool() public {
        checkAccounting(0, 0, 0);
        vm.expectRevert(AMMPool.InsufficientLiquidity.selector);
        pool.quoteSwap(address(a), 1);
        vm.expectRevert(AMMPool.InsufficientLiquidity.selector);
        pool.previewRemoveLiquidity(1);
    }

    function test_AM04_WritesDisabled() public {
        fund(1000, 2000, 1000);
        vm.startPrank(LP);
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.swapExactIn(address(a), 100, 1, block.timestamp + 1);
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.addLiquidity(10, 20, 1, block.timestamp + 1);
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.removeLiquidity(10, 1, 1, block.timestamp + 1);
        vm.stopPrank();
        checkAccounting(1000, 2000, 1000);
    }

    function test_AM05_Forward() public {
        fund(1000, 2000, 1000);
        assertEq(pool.quoteSwap(address(a), 100), 181);
        assertEq(pool.quoteSwap(address(a), 1), 1);
    }

    function test_AM06_Reverse() public {
        fund(1000, 2000, 1000);
        assertEq(pool.quoteSwap(address(b), 100), 47);
    }

    function test_AM07_InvalidSwaps() public {
        fund(10, 10, 10);
        vm.expectRevert(AMMPool.InvalidToken.selector);
        pool.quoteSwap(address(pool), 1);
        vm.expectRevert(AMMPool.InvalidToken.selector);
        pool.quoteSwap(address(0), 1);
        vm.expectRevert(AMMPool.InvalidAmount.selector);
        pool.quoteSwap(address(a), 0);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.quoteSwap(address(a), 1);
    }

    function test_AM08_InitialLiquidity() public view {
        assertEq(pool.previewAddLiquidity(2, 3), 2);
        assertEq(pool.previewAddLiquidity(9, 16), 12);
        assertEq(pool.previewAddLiquidity(1, 1), 1);
        checkAccounting(0, 0, 0);
    }

    function test_AM09_FundedLiquidity() public {
        fund(3, 5, 3);
        assertEq(pool.previewAddLiquidity(2, 4), 2);
        assertEq(pool.previewAddLiquidity(3, 5), 3);
        checkAccounting(3, 5, 3);
    }

    function test_AM10_InvalidDeposits() public {
        vm.expectRevert(AMMPool.InvalidAmount.selector);
        pool.previewAddLiquidity(0, 1);
        vm.expectRevert(AMMPool.InvalidAmount.selector);
        pool.previewAddLiquidity(1, 0);
        fund(3, 5, 3);
        vm.expectRevert(AMMPool.InvalidLiquidityRatio.selector);
        pool.previewAddLiquidity(2, 3);
        vm.expectRevert(AMMPool.InvalidLiquidityRatio.selector);
        pool.previewAddLiquidity(2, 5);
        setAccounting(3, 5, 1);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.previewAddLiquidity(1, 2);
    }

    function test_AM11_RedemptionWithoutOwnership() public {
        fund(7, 11, 5);
        assertEq(pool.balanceOf(address(this)), 0);
        (uint256 u, uint256 v) = pool.previewRemoveLiquidity(2);
        assertEq(u, 2);
        assertEq(v, 4);
        (u, v) = pool.previewRemoveLiquidity(5);
        assertEq(u, 7);
        assertEq(v, 11);
        checkAccounting(7, 11, 5);
    }

    function test_AM12_InvalidRedemptions() public {
        fund(5, 5, 5);
        vm.expectRevert(AMMPool.InvalidShares.selector);
        pool.previewRemoveLiquidity(0);
        vm.expectRevert(AMMPool.InvalidShares.selector);
        pool.previewRemoveLiquidity(6);
        setAccounting(1, 5, 5);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.previewRemoveLiquidity(1);
        setAccounting(5, 1, 5);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.previewRemoveLiquidity(1);
    }

    function rejectPreviews(bytes4 reason) private {
        vm.expectRevert(reason);
        pool.quoteSwap(address(a), 2);
        vm.expectRevert(reason);
        pool.previewAddLiquidity(1, 1);
        vm.expectRevert(reason);
        pool.previewRemoveLiquidity(1);
    }

    function test_AM13_InconsistentState() public {
        setAccounting(1, 1, 0);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
        setAccounting(0, 1, 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
        setAccounting(1, 0, 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
        setAccounting(0, 0, 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
    }

    function test_AM13_Shortfalls() public {
        fund(10, 10, 10);
        setAccounting(11, 10, 10);
        rejectPreviews(AMMPool.InsufficientReserveCoverage.selector);
        setAccounting(10, 11, 10);
        rejectPreviews(AMMPool.InsufficientReserveCoverage.selector);
    }

    function test_AM13_DonationsExcluded() public {
        fund(1000, 2000, 1000);
        assertTrue(a.transfer(address(pool), 500));
        assertTrue(b.transfer(address(pool), 100));
        assertEq(pool.quoteSwap(address(a), 100), 181);
        assertEq(pool.quoteSwap(address(b), 100), 47);
        assertEq(pool.previewAddLiquidity(10, 20), 10);
        (uint256 u, uint256 v) = pool.previewRemoveLiquidity(1000);
        assertEq(u, 1000);
        assertEq(v, 2000);
        checkAccounting(1000, 2000, 1000);
        assertEq(a.balanceOf(address(pool)), 1500);
        assertEq(b.balanceOf(address(pool)), 2100);
    }

    function test_AM14_InputLimits() public {
        assertEq(pool.previewAddLiquidity(M, M), M);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(M + 1, 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, type(uint256).max);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.quoteSwap(address(b), type(uint256).max);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewRemoveLiquidity(M + 1);
    }

    function test_AM14_ProjectedLimits() public {
        fund(M - 2, M - 1, M - 1);
        assertEq(pool.quoteSwap(address(a), 2), 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.quoteSwap(address(b), 2);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(3, 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, 2);
        assertTrue(a.transfer(address(pool), 1));
        setAccounting(M - 1, M - 1, M - 1);
        assertEq(pool.previewAddLiquidity(1, 1), 1);
        setAccounting(1, 1, M);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, 1);
    }

    function test_AM14_InvalidStoredQuantities() public {
        setAccounting(M + 1, 1, 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
        setAccounting(1, M + 1, 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
        setAccounting(1, 1, M + 1);
        rejectPreviews(AMMPool.InvalidPoolState.selector);
    }

    function test_G44_AP15_EventSignatures() public pure {
        assertEq(AMMPool.Swap.selector, keccak256("Swap(address,address,uint256,uint256)"));
        assertEq(AMMPool.LiquidityAdded.selector, keccak256("LiquidityAdded(address,uint256,uint256,uint256)"));
        assertEq(AMMPool.LiquidityRemoved.selector, keccak256("LiquidityRemoved(address,uint256,uint256,uint256)"));
    }

    function test_G44_V01() public {
        fund(1000 * U, 1000 * U, 1000 * U);
        assertEq(pool.quoteSwap(address(a), 10 * U), 9871580343970612988);
    }

    function test_G44_V05() public {
        fund(10, 10, 10);
        assertEq(pool.quoteSwap(address(a), 2), 1);
    }

    function test_G44_V06_V07() public {
        fund(M - 1000, M, 1);
        assertEq(pool.quoteSwap(address(a), 1000), 997);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.quoteSwap(address(a), 1001);
    }

    function test_G44_V08() public {
        fund(1, M, 1);
        assertEq(pool.quoteSwap(address(a), M - 1), M - 2);
    }

    function test_G44_V09_AP12() public {
        assertEq(pool.previewAddLiquidity(1000 * U, 1000 * U), 1000 * U);
        assertTrue(a.transfer(address(pool), 9));
        assertTrue(b.transfer(address(pool), 17));
        checkAccounting(0, 0, 0);
        assertEq(pool.previewAddLiquidity(1000 * U, 1000 * U), 1000 * U);
    }

    function test_G44_V14() public {
        fund(1000 * U, 1000 * U, 1000 * U);
        assertEq(pool.previewAddLiquidity(100 * U, 100 * U), 100 * U);
    }

    function test_G44_V15() public {
        fund(M - 1000, M - 1000, M - 1000);
        assertEq(pool.previewAddLiquidity(1000, 1000), 1000);
    }

    function test_G44_V16() public {
        fund(M - 3, M - 1, M - 5);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(2, 3);
    }

    function test_G44_V17() public {
        fund(100, 100, 1);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.previewAddLiquidity(1, 1);
    }

    function test_G44_V18() public {
        fund(1, 1, M - 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, 1);
    }

    function test_G44_V21() public {
        fund(1, 100, 2);
        vm.expectRevert(AMMPool.ZeroOutput.selector);
        pool.previewRemoveLiquidity(1);
    }

    function test_G44_V22() public {
        fund(M, M, M);
        (uint256 u, uint256 v) = pool.previewRemoveLiquidity(M - 1);
        assertEq(u, M - 1);
        assertEq(v, M - 1);
    }

    function test_G44_V23() public {
        fund(1, 1, 1);
        uint256 n = type(uint256).max;
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.quoteSwap(address(a), n);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(n, 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, n);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewRemoveLiquidity(n);
    }

    function test_G44_AP14() public {
        fund(10, 10, 10);
        address stranger = address(0xbeef);
        vm.startPrank(stranger);
        assertTrue(a.approve(address(pool), 7));
        assertTrue(b.approve(address(pool), 8));
        vm.recordLogs();
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.swapExactIn(address(a), 2, 1, block.timestamp + 100);
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.addLiquidity(1, 1, 1, block.timestamp + 100);
        vm.expectRevert(AMMPool.NotImplemented.selector);
        pool.removeLiquidity(1, 1, 1, block.timestamp + 100);
        assertEq(vm.getRecordedLogs().length, 0);
        vm.stopPrank();
        checkAccounting(10, 10, 10);
        assertEq(a.allowance(stranger, address(pool)), 7);
        assertEq(b.allowance(stranger, address(pool)), 8);
        assertEq(a.balanceOf(address(pool)), 10);
        assertEq(b.balanceOf(address(pool)), 10);
        assertEq(a.balanceOf(stranger), 0);
        assertEq(b.balanceOf(stranger), 0);
    }

    function test_G44_CapRouting() public {
        // Supplied B fits, but canonical B exceeds remaining capacity.
        fund(1, M - 1, 1);
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(1, 1);
        // Canonical B also exceeds the absolute cap.
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.previewAddLiquidity(2, 1);
        // Within capacity, a noncanonical amount is still a ratio error.
        setAccounting(1, M / 2, 1);
        vm.expectRevert(AMMPool.InvalidLiquidityRatio.selector);
        pool.previewAddLiquidity(1, 1);
    }

    function testFuzz_G44_AP09(uint112 i, uint112 j, uint112 k, bool reverse) public {
        uint256 x = bound(i, 1, M - 1);
        uint256 y = bound(j, 1, M);
        uint256 d = bound(k, 1, M - x);
        if (reverse) fund(y, x, 1);
        else fund(x, y, 1);
        address token = reverse ? address(b) : address(a);
        uint256 D = 1000 * x + 997 * d;
        uint256 q = y - (1000 * x * y + D - 1) / D;
        if (q == 0) {
            vm.expectRevert(AMMPool.ZeroOutput.selector);
            pool.quoteSwap(token, d);
        } else {
            assertEq(pool.quoteSwap(token, d), q);
            assertLt(q, y);
            assertGe((x + d) * (y - q), x * y);
        }
        vm.expectRevert(AMMPool.AmountTooLarge.selector);
        pool.quoteSwap(token, M - x + 1);
    }

    function testFuzz_G44_AP10(uint112 i, uint112 j, uint112 k, uint112 l) public {
        uint256 x = bound(i, 1, M / 2);
        uint256 y = bound(j, 1, M / 2);
        uint256 s = bound(k, 1, M);
        uint256 d = bound(l, 1, x);
        fund(x, y, s);
        uint256 e = (d * y + x - 1) / x;
        uint256 m = d * s / x;
        if (m == 0) vm.expectRevert(AMMPool.ZeroOutput.selector);
        else if (m > M - s) vm.expectRevert(AMMPool.AmountTooLarge.selector);
        uint256 r = pool.previewAddLiquidity(d, e);
        if (m > 0 && m <= M - s) assertEq(r, m);
        vm.expectRevert(AMMPool.InvalidLiquidityRatio.selector);
        pool.previewAddLiquidity(d, e + 1);
    }

    function testFuzz_G44_AP11(uint112 i, uint112 j, uint112 k, uint112 l) public {
        uint256 x = bound(i, 1, M);
        uint256 y = bound(j, 1, M);
        uint256 s = bound(k, 1, M);
        uint256 d = bound(l, 1, s);
        fund(x, y, s);
        if (x * d < s || y * d < s) {
            vm.expectRevert(AMMPool.ZeroOutput.selector);
            pool.previewRemoveLiquidity(d);
            return;
        }
        (uint256 u, uint256 v) = pool.previewRemoveLiquidity(d);
        assertGt(u, 0);
        assertGt(v, 0);
        assertEq(u, x * d / s);
        assertEq(v, y * d / s);
        if (d < s) {
            assertLt(u, x);
            assertLt(v, y);
        }
    }
}
