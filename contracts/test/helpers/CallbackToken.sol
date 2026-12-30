// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {DemoToken} from "../../src/DemoToken.sol";
import {AMMPool} from "../../src/AMMPool.sol";

/// @dev Test-only token B. Its callback runs after the ordinary ERC20 balance update.
contract CallbackToken is DemoToken {
    AMMPool private target;
    bool private disturbA;
    uint256 public callbacks;
    bytes public swapError;
    bytes public addError;
    bytes public removeError;

    constructor(uint256 supply) DemoToken("Callback B", "CB", supply, msg.sender) {}

    function arm(AMMPool pool, bool changeA) external {
        target = pool;
        disturbA = changeA;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (address(target) == address(0) || msg.sender != address(target)) return;
        if (disturbA) {
            // Alter A during B settlement without affecting the B leg.
            require(DemoToken(target.tokenA()).transfer(address(target), 1));
            return;
        }
        ++callbacks;
        try target.swapExactIn(address(this), 2, 1, block.timestamp) {
            revert("nested swap succeeded");
        } catch (bytes memory data) {
            swapError = data;
        }
        try target.addLiquidity(1, 1, 1, block.timestamp) {
            revert("nested deposit succeeded");
        } catch (bytes memory data) {
            addError = data;
        }
        try target.removeLiquidity(1, 1, 1, block.timestamp) {
            revert("nested redemption succeeded");
        } catch (bytes memory data) {
            removeError = data;
        }
    }
}
