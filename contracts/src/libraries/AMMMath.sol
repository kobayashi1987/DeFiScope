// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @dev AMMPool validates positive inputs and funded reserves/supply up to uint112.max
/// before calling these helpers. Products fit in 224 bits, or 234 with the fee factor.
library AMMMath {
    uint16 private constant SCALE = 1000;
    uint16 private constant INPUT_FACTOR = 997;
    uint16 internal constant FEE_BPS = (SCALE - INPUT_FACTOR) * 10;

    function quoteSwap(uint256 reserveIn, uint256 reserveOut, uint256 amountIn) internal pure returns (uint256) {
        // Keep the fee-adjusted input scaled until the final division to avoid rounding twice.
        uint256 scaledIn = amountIn * INPUT_FACTOR;
        return scaledIn * reserveOut / (reserveIn * SCALE + scaledIn);
    }

    function initialShares(uint256 amountA, uint256 amountB) internal pure returns (uint256) {
        return Math.sqrt(amountA * amountB);
    }

    function requiredAmountB(uint256 reserveA, uint256 reserveB, uint256 amountA) internal pure returns (uint256) {
        return Math.ceilDiv(amountA * reserveB, reserveA);
    }

    function additionalShares(uint256 reserveA, uint256 reserveB, uint256 supply, uint256 amountA, uint256 amountB)
        internal
        pure
        returns (uint256)
    {
        return Math.min(amountA * supply / reserveA, amountB * supply / reserveB);
    }

    function withdrawal(uint256 reserveA, uint256 reserveB, uint256 supply, uint256 shares)
        internal
        pure
        returns (uint256 amountA, uint256 amountB)
    {
        return (shares * reserveA / supply, shares * reserveB / supply);
    }
}
