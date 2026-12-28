// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

contract ToolchainSmokeTest is Test {
    function test_ToolchainSmoke() public pure {
        assertEq(Strings.toString(42), "42");
    }
}
