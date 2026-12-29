// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {AMMMath} from "../src/libraries/AMMMath.sol";

contract AMMMathTest is Test {
    uint256 private constant M = type(uint112).max;

    function test_AM05_SwapRounding() public pure {
        assertEq(AMMMath.quoteSwap(1000, 2000, 100), 181);
        assertEq(AMMMath.quoteSwap(1000, 2000, 1), 1);
        assertEq(AMMMath.quoteSwap(10, 10, 1), 0);
    }

    function test_AM09_CanonicalDeposit() public pure {
        assertEq(AMMMath.requiredAmountB(3, 5, 2), 4);
        assertEq(AMMMath.additionalShares(3, 5, 3, 2, 4), 2);
        assertEq(AMMMath.requiredAmountB(3, 5, 3), 5);
    }

    function test_AM14_LargeProducts() public pure {
        assertEq(AMMMath.initialShares(M, M), M);
        assertEq(AMMMath.initialShares(M, M - 1), M - 1);
        assertEq(AMMMath.requiredAmountB(1, M, M), M * M);
        (uint256 a, uint256 b) = AMMMath.withdrawal(M, M, M, M);
        assertEq(a, M);
        assertEq(b, M);
    }

    // Bracket the exact rational price rather than recomputing its integer quotient.
    function testFuzz_AM15_PriceAndInvariant(uint112 xSeed, uint112 ySeed, uint112 dSeed) public pure {
        uint256 x = bound(xSeed, 1, M - 1);
        uint256 y = bound(ySeed, 1, M);
        uint256 d = bound(dSeed, 1, M - x);
        uint256 q = AMMMath.quoteSwap(x, y, d);
        assertLt(q, y);
        assertGe((x + d) * (y - q), x * y);
        uint256 scaledX = 10000 * x + 9970 * d;
        assertGe(scaledX * (y - q), 10000 * x * y);
        assertLt(scaledX * (y - q - 1), 10000 * x * y);
        if (d < M - x) assertGe(AMMMath.quoteSwap(x, y, d + 1), q);
    }

    function testFuzz_AM16_InitialShares(uint112 aSeed, uint112 bSeed) public pure {
        uint256 a = bound(aSeed, 1, M);
        uint256 b = bound(bSeed, 1, M);
        uint256 m = AMMMath.initialShares(a, b);
        assertEq(m, AMMMath.initialShares(b, a));
        assertLe(m * m, a * b);
        assertGt((m + 1) * (m + 1), a * b);
    }

    function testFuzz_AM16_DepositRounding(uint112 xSeed, uint112 ySeed, uint112 sSeed, uint112 aSeed) public pure {
        // Contributions up to the original reserves keep all projected quantities in range.
        uint256 x = bound(xSeed, 1, M / 2);
        uint256 y = bound(ySeed, 1, M / 2);
        uint256 s = bound(sSeed, 1, M / 2);
        uint256 a = bound(aSeed, 1, x);
        uint256 b = AMMMath.requiredAmountB(x, y, a);
        assertGe(b * x, a * y);
        assertLt((b - 1) * x, a * y);
        uint256 m = AMMMath.additionalShares(x, y, s, a, b);
        assertLe(m * x, a * s);
        assertLe(m * y, b * s);
        assertTrue((m + 1) * x > a * s || (m + 1) * y > b * s);
    }

    function testFuzz_AM16_Redemption(uint112 xSeed, uint112 ySeed, uint112 sSeed, uint112 lSeed) public pure {
        uint256 x = bound(xSeed, 1, M);
        uint256 y = bound(ySeed, 1, M);
        uint256 s = bound(sSeed, 1, M);
        uint256 l = bound(lSeed, 1, s);
        (uint256 a, uint256 b) = AMMMath.withdrawal(x, y, s, l);
        assertLe(a * s, l * x);
        assertGt((a + 1) * s, l * x);
        assertLe(b * s, l * y);
        assertGt((b + 1) * s, l * y);
        (a, b) = AMMMath.withdrawal(x, y, s, s);
        assertEq(a, x);
        assertEq(b, y);
    }
}
