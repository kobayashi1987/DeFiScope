// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AMMMath} from "./libraries/AMMMath.sol";

/// @notice Local two-token pool. The pool's ERC-20 balances represent LP shares.
/// @dev Quotes use accounted reserves. Swaps, deposits and withdrawals remain disabled.
contract AMMPool is ERC20, ReentrancyGuard {
    address public immutable tokenA;
    address public immutable tokenB;
    uint16 public constant feeBps = AMMMath.FEE_BPS;
    uint256 public constant maxRaw = type(uint112).max;

    uint256 private reserveA;
    uint256 private reserveB;

    error InvalidTokenPair();
    error InvalidToken();
    error InvalidAmount();
    error AmountTooLarge();
    error InvalidPoolState();
    error InsufficientLiquidity();
    error InsufficientReserveCoverage();
    error InvalidLiquidityRatio();
    error ZeroOutput();
    error InvalidShares();
    error NotImplemented();

    event Swap(address indexed actor, address indexed tokenIn, uint256 amountIn, uint256 amountOut);
    event LiquidityAdded(address indexed actor, uint256 amountA, uint256 amountB, uint256 shares);
    event LiquidityRemoved(address indexed actor, uint256 amountA, uint256 amountB, uint256 shares);

    constructor(address tokenA_, address tokenB_) ERC20("DeFiScope LP Token", "DSLP") {
        if (
            tokenA_ == address(0) || tokenB_ == address(0) || tokenA_ == tokenB_ || tokenA_.code.length == 0
                || tokenB_.code.length == 0
        ) revert InvalidTokenPair();
        tokenA = tokenA_;
        tokenB = tokenB_;
    }

    /// @notice Accounted reserves in pair order, excluding unsolicited transfers.
    function getReserves() external view returns (uint256 reserveA_, uint256 reserveB_) {
        return (reserveA, reserveB);
    }

    function quoteSwap(address tokenIn, uint256 amountIn) external view returns (uint256 amountOut) {
        if (tokenIn != tokenA && tokenIn != tokenB) revert InvalidToken();
        _validateAmount(amountIn);
        if (_validatedSupply() == 0) revert InsufficientLiquidity();
        (uint256 reserveIn, uint256 reserveOut) = tokenIn == tokenA ? (reserveA, reserveB) : (reserveB, reserveA);
        _validateIncrease(reserveIn, amountIn);
        amountOut = AMMMath.quoteSwap(reserveIn, reserveOut, amountIn);
        if (amountOut == 0) revert ZeroOutput();
    }

    function previewAddLiquidity(uint256 amountA, uint256 amountB) external view returns (uint256 shares) {
        _validateAmount(amountA);
        _validateAmount(amountB);
        uint256 supply = _validatedSupply();
        _validateIncrease(reserveA, amountA);
        _validateIncrease(reserveB, amountB);
        if (supply == 0) {
            shares = AMMMath.initialShares(amountA, amountB);
        } else {
            uint256 requiredB = AMMMath.requiredAmountB(reserveA, reserveB, amountA);
            _validateIncrease(reserveB, requiredB);
            if (amountB != requiredB) revert InvalidLiquidityRatio();
            shares = AMMMath.additionalShares(reserveA, reserveB, supply, amountA, amountB);
        }
        if (shares == 0) revert ZeroOutput();
        _validateIncrease(supply, shares);
    }

    /// @notice Preview redemption independently of the caller's LP balance.
    function previewRemoveLiquidity(uint256 shares) external view returns (uint256 amountA, uint256 amountB) {
        if (shares == 0) revert InvalidShares();
        if (shares > maxRaw) revert AmountTooLarge();
        uint256 supply = _validatedSupply();
        if (supply == 0) revert InsufficientLiquidity();
        if (shares > supply) revert InvalidShares();
        (amountA, amountB) = AMMMath.withdrawal(reserveA, reserveB, supply, shares);
        if (amountA == 0 || amountB == 0) revert ZeroOutput();
    }

    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint256 deadline)
        external
        returns (uint256 amountOut)
    {
        revert NotImplemented();
    }

    function addLiquidity(uint256 amountA, uint256 amountB, uint256 minShares, uint256 deadline)
        external
        returns (uint256 shares)
    {
        revert NotImplemented();
    }

    function removeLiquidity(uint256 shares, uint256 minA, uint256 minB, uint256 deadline)
        external
        returns (uint256 amountA, uint256 amountB)
    {
        revert NotImplemented();
    }

    function _validateAmount(uint256 amount) private pure {
        if (amount == 0) revert InvalidAmount();
        if (amount > maxRaw) revert AmountTooLarge();
    }

    // Called only after bounding the current reserves.
    function _validateIncrease(uint256 current, uint256 amount) private pure {
        if (amount > maxRaw - current) revert AmountTooLarge();
    }

    /// @dev Only the all-zero state and fully funded states are consistent.
    function _validatedSupply() private view returns (uint256 supply) {
        supply = totalSupply();
        if (reserveA > maxRaw || reserveB > maxRaw || supply > maxRaw) revert InvalidPoolState();
        if (supply == 0 && reserveA == 0 && reserveB == 0) return 0;
        if (supply == 0 || reserveA == 0 || reserveB == 0) revert InvalidPoolState();
        if (IERC20(tokenA).balanceOf(address(this)) < reserveA || IERC20(tokenB).balanceOf(address(this)) < reserveB) {
            revert InsufficientReserveCoverage();
        }
    }
}
