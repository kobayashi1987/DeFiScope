// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AMMMath} from "./libraries/AMMMath.sol";

/// @notice Local two-token pool. The pool's ERC-20 balances represent LP shares.
/// @dev Pricing and redemption use accounted reserves, excluding unsolicited transfers.
contract AMMPool is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct TransferBalances {
        uint256 sender;
        uint256 receiver;
    }

    struct SwapQuote {
        IERC20 tokenOut;
        uint256 amountOut;
        uint256 nextA;
        uint256 nextB;
        uint256 supply;
    }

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
    error DeadlineExpired();
    error SlippageExceeded();
    error UnexpectedTransferDelta();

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
        return _calculateSwap(tokenIn, amountIn).amountOut;
    }

    function _calculateSwap(address tokenIn, uint256 amountIn) private view returns (SwapQuote memory quote) {
        if (tokenIn != tokenA && tokenIn != tokenB) revert InvalidToken();
        _validateAmount(amountIn);
        quote.supply = _validatedSupply();
        if (quote.supply == 0) revert InsufficientLiquidity();
        bool aIn = tokenIn == tokenA;
        (uint256 reserveIn, uint256 reserveOut) = aIn ? (reserveA, reserveB) : (reserveB, reserveA);
        _validateIncrease(reserveIn, amountIn);
        quote.amountOut = AMMMath.quoteSwap(reserveIn, reserveOut, amountIn);
        if (quote.amountOut == 0) revert ZeroOutput();
        if (quote.amountOut >= reserveOut) revert InvalidPoolState();

        // Pricing discounts the input for the fee, but the pool retains the full input.
        quote.tokenOut = IERC20(aIn ? tokenB : tokenA);
        uint256 nextIn = reserveIn + amountIn;
        uint256 nextOut = reserveOut - quote.amountOut;
        (quote.nextA, quote.nextB) = aIn ? (nextIn, nextOut) : (nextOut, nextIn);
    }

    function previewAddLiquidity(uint256 amountA, uint256 amountB) external view returns (uint256 shares) {
        (shares,) = _calculateAddLiquidity(amountA, amountB);
    }

    function _calculateAddLiquidity(uint256 amountA, uint256 amountB)
        private
        view
        returns (uint256 shares, uint256 supply)
    {
        _validateAmount(amountA);
        _validateAmount(amountB);
        supply = _validatedSupply();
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
        (amountA, amountB,) = _calculateRemoveLiquidity(shares, false);
    }

    function _calculateRemoveLiquidity(uint256 shares, bool requireOwnership)
        private
        view
        returns (uint256 amountA, uint256 amountB, uint256 supply)
    {
        if (shares == 0) revert InvalidShares();
        if (shares > maxRaw) revert AmountTooLarge();
        supply = _validatedSupply();
        if (supply == 0) revert InsufficientLiquidity();
        if (shares > supply || (requireOwnership && shares > balanceOf(msg.sender))) revert InvalidShares();
        (amountA, amountB) = AMMMath.withdrawal(reserveA, reserveB, supply, shares);
        if (amountA == 0 || amountB == 0) revert ZeroOutput();
    }

    /// @notice Exchange the caller's exact input for at least minOut by the inclusive deadline.
    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256 amountOut)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (minOut == 0) revert InvalidAmount();
        SwapQuote memory quote = _calculateSwap(tokenIn, amountIn);
        amountOut = quote.amountOut;
        if (amountOut < minOut) revert SlippageExceeded();

        _settleSwap(IERC20(tokenIn), amountIn, quote);
        if (_validatedSupply() != quote.supply) revert InvalidPoolState();
        emit Swap(msg.sender, tokenIn, amountIn, amountOut);
    }

    function _settleSwap(IERC20 tokenIn, uint256 amountIn, SwapQuote memory quote) private {
        TransferBalances memory beforeIn = _balancesOf(tokenIn, msg.sender, address(this));
        TransferBalances memory beforeOut = _balancesOf(quote.tokenOut, address(this), msg.sender);
        _pullExact(tokenIn, amountIn, beforeIn);
        reserveA = quote.nextA;
        reserveB = quote.nextB;
        TransferBalances memory afterOut =
            _pushExact(quote.tokenOut, quote.amountOut, _balancesOf(quote.tokenOut, address(this), msg.sender));

        // Reconcile both legs against the balances before the first transfer.
        _checkExactDelta(beforeIn, _balancesOf(tokenIn, msg.sender, address(this)), amountIn);
        _checkExactDelta(beforeOut, afterOut, quote.amountOut);
    }

    function addLiquidity(uint256 amountA, uint256 amountB, uint256 minShares, uint256 deadline)
        external
        nonReentrant
        returns (uint256 shares)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (minShares == 0) revert InvalidAmount();
        uint256 supply;
        (shares, supply) = _calculateAddLiquidity(amountA, amountB);
        if (shares < minShares) revert SlippageExceeded();

        _collectDeposit(amountA, amountB);
        reserveA += amountA;
        reserveB += amountB;
        _mint(msg.sender, shares);
        if (_validatedSupply() != supply + shares) revert InvalidPoolState();
        emit LiquidityAdded(msg.sender, amountA, amountB, shares);
    }

    /// @notice Burn the caller's shares and pay both underlying tokens directly to the caller.
    function removeLiquidity(uint256 shares, uint256 minA, uint256 minB, uint256 deadline)
        external
        nonReentrant
        returns (uint256 amountA, uint256 amountB)
    {
        if (block.timestamp > deadline) revert DeadlineExpired();
        if (minA == 0 || minB == 0) revert InvalidAmount();
        uint256 supply;
        (amountA, amountB, supply) = _calculateRemoveLiquidity(shares, true);
        if (amountA < minA || amountB < minB) revert SlippageExceeded();

        _settleWithdrawal(shares, amountA, amountB);
        if (_validatedSupply() != supply - shares) revert InvalidPoolState();
        emit LiquidityRemoved(msg.sender, amountA, amountB, shares);
    }

    function _settleWithdrawal(uint256 shares, uint256 amountA, uint256 amountB) private {
        IERC20 a = IERC20(tokenA);
        IERC20 b = IERC20(tokenB);
        TransferBalances memory beforeA = _balancesOf(a, address(this), msg.sender);
        TransferBalances memory beforeB = _balancesOf(b, address(this), msg.sender);

        _burn(msg.sender, shares);
        reserveA -= amountA;
        reserveB -= amountB;

        _pushExact(a, amountA, beforeA);
        TransferBalances memory afterB = _pushExact(b, amountB, _balancesOf(b, address(this), msg.sender));
        // Reconcile both assets against the snapshots taken before either payout.
        _checkExactDelta(beforeA, _balancesOf(a, address(this), msg.sender), amountA);
        _checkExactDelta(beforeB, afterB, amountB);
    }

    function _pushExact(IERC20 token, uint256 amount, TransferBalances memory prior)
        private
        returns (TransferBalances memory current)
    {
        token.safeTransfer(msg.sender, amount);
        current = _balancesOf(token, address(this), msg.sender);
        _checkExactDelta(prior, current, amount);
    }

    function _collectDeposit(uint256 amountA, uint256 amountB) private {
        IERC20 a = IERC20(tokenA);
        IERC20 b = IERC20(tokenB);
        // Check each leg and the whole deposit so neither transfer can disturb the other asset.
        TransferBalances memory beforeA = _balancesOf(a, msg.sender, address(this));
        TransferBalances memory beforeB = _balancesOf(b, msg.sender, address(this));
        _pullExact(a, amountA, beforeA);
        TransferBalances memory afterB = _pullExact(b, amountB, _balancesOf(b, msg.sender, address(this)));
        _checkExactDelta(beforeA, _balancesOf(a, msg.sender, address(this)), amountA);
        _checkExactDelta(beforeB, afterB, amountB);
    }

    function _pullExact(IERC20 token, uint256 amount, TransferBalances memory prior)
        private
        returns (TransferBalances memory current)
    {
        token.safeTransferFrom(msg.sender, address(this), amount);
        current = _balancesOf(token, msg.sender, address(this));
        _checkExactDelta(prior, current, amount);
    }

    function _balancesOf(IERC20 token, address sender, address receiver)
        private
        view
        returns (TransferBalances memory)
    {
        return TransferBalances(token.balanceOf(sender), token.balanceOf(receiver));
    }

    function _checkExactDelta(TransferBalances memory prior, TransferBalances memory current, uint256 amount)
        private
        pure
    {
        if (
            current.sender > prior.sender || prior.sender - current.sender != amount
                || current.receiver < prior.receiver || current.receiver - prior.receiver != amount
        ) revert UnexpectedTransferDelta();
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
