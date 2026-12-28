// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title DemoToken
/// @notice Fixed-supply demonstration token for local DeFiScope testing.
contract DemoToken is ERC20 {
    /// @param name_ Human-readable token name.
    /// @param symbol_ Token symbol.
    /// @param initialSupply_ Exact supply in raw units (10^18 units per display token).
    /// @param recipient_ Address receiving the entire supply at construction.
    constructor(string memory name_, string memory symbol_, uint256 initialSupply_, address recipient_)
        ERC20(name_, symbol_)
    {
        _mint(recipient_, initialSupply_);
    }
}
