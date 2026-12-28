// SPDX-License-Identifier: MIT
pragma solidity 0.8.36;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {DemoToken} from "../src/DemoToken.sol";

contract DemoTokenTest is Test {
    uint256 internal constant UNIT = 1e18;
    uint256 internal constant SUPPLY = 1_000_000 * UNIT;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    DemoToken internal token;

    function setUp() public {
        token = new DemoToken("Demo A", "DEMO-A", SUPPLY, alice);
    }

    // Alice owns the initial supply. Bob receives tokens and Carol can spend on Alice's behalf.
    function assertState(uint256 received, uint256 remainingAllowance) internal view {
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.balanceOf(alice), SUPPLY - received);
        assertEq(token.balanceOf(bob), received);
        assertEq(token.balanceOf(carol), 0);
        assertEq(token.allowance(alice, carol), remainingAllowance);
    }

    function approveCarol(uint256 amount) internal {
        vm.prank(alice);
        assertTrue(token.approve(carol, amount));
    }

    function test_DT01_MetadataAndInitialAllocation() public view {
        assertEq(token.name(), "Demo A");
        assertEq(token.symbol(), "DEMO-A");
        assertEq(token.decimals(), 18);
        assertEq(token.balanceOf(address(this)), 0);
        assertState(0, 0);
    }

    function test_DT01_RawUnitsAndZeroSupply() public {
        DemoToken single = new DemoToken("Single", "ONE", 1, bob);
        assertEq(single.totalSupply(), 1);
        assertEq(single.balanceOf(bob), 1);

        DemoToken empty = new DemoToken("Empty", "ZERO", 0, alice);
        assertEq(empty.totalSupply(), 0);
        assertEq(empty.balanceOf(alice), 0);
    }

    function test_DT02_IndependentInstances() public {
        DemoToken other = new DemoToken("Demo B", "DEMO-B", 7 * UNIT, alice);
        assertNotEq(address(token), address(other));
        assertEq(other.name(), "Demo B");
        assertEq(other.symbol(), "DEMO-B");
        assertEq(other.decimals(), 18);

        approveCarol(3 * UNIT);
        vm.prank(alice);
        assertTrue(token.transfer(bob, UNIT));
        assertEq(other.balanceOf(alice), 7 * UNIT);
        assertEq(other.balanceOf(bob), 0);
        assertEq(other.allowance(alice, carol), 0);

        vm.startPrank(alice);
        assertTrue(other.approve(carol, UNIT));
        assertTrue(other.transfer(bob, 2 * UNIT));
        vm.stopPrank();
        assertEq(other.totalSupply(), 7 * UNIT);
        assertEq(other.balanceOf(alice), 5 * UNIT);
        assertEq(other.balanceOf(bob), 2 * UNIT);
        assertEq(other.allowance(alice, carol), UNIT);
        assertState(UNIT, 3 * UNIT);
    }

    function test_DT03_ConstructorMintEvent() public {
        vm.recordLogs();
        DemoToken created = new DemoToken("Demo B", "DEMO-B", 42, bob);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        assertEq(logs[0].emitter, address(created));
        assertEq(logs[0].topics.length, 3);
        assertEq(logs[0].topics[0], IERC20.Transfer.selector);
        assertEq(logs[0].topics[1], bytes32(0));
        assertEq(logs[0].topics[2], bytes32(uint256(uint160(bob))));
        assertEq(logs[0].data, abi.encode(uint256(42)));
    }

    function test_DT04_TransferAndDrainRemainingBalance() public {
        vm.expectEmit(address(token));
        emit IERC20.Transfer(alice, bob, 100 * UNIT);
        vm.prank(alice);
        assertTrue(token.transfer(bob, 100 * UNIT));
        assertState(100 * UNIT, 0);
        vm.prank(alice);
        assertTrue(token.transfer(bob, SUPPLY - 100 * UNIT));
        assertState(SUPPLY, 0);
    }

    function test_DT05_ZeroTransferFromEmptyAccount() public {
        vm.expectEmit(address(token));
        emit IERC20.Transfer(bob, alice, 0);
        vm.prank(bob);
        assertTrue(token.transfer(alice, 0));
        assertState(0, 0);
    }

    function test_DT05_SelfTransfer() public {
        vm.expectEmit(address(token));
        emit IERC20.Transfer(alice, alice, SUPPLY);
        vm.prank(alice);
        assertTrue(token.transfer(alice, SUPPLY));
        assertState(0, 0);
    }

    function test_DT06_InsufficientBalance() public {
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, alice, SUPPLY, SUPPLY + 1)
        );
        vm.prank(alice);
        token.transfer(bob, SUPPLY + 1);
        assertState(0, 0);
    }

    function test_DT07_ApproveReplaceRevoke() public {
        uint256[3] memory approvals = [10 * UNIT, 3 * UNIT, uint256(0)];
        for (uint256 i; i < approvals.length; ++i) {
            vm.expectEmit(address(token));
            emit IERC20.Approval(alice, carol, approvals[i]);
            approveCarol(approvals[i]);
            assertState(0, approvals[i]);
        }
    }

    function test_DT08_FiniteAllowanceAndExactExhaustion() public {
        approveCarol(5 * UNIT);
        vm.expectEmit(address(token));
        emit IERC20.Transfer(alice, bob, 2 * UNIT);
        vm.prank(carol);
        assertTrue(token.transferFrom(alice, bob, 2 * UNIT));
        assertState(2 * UNIT, 3 * UNIT);
        vm.prank(carol);
        assertTrue(token.transferFrom(alice, bob, 3 * UNIT));
        assertState(5 * UNIT, 0);
    }

    function test_DT09_UnauthorizedAndExcessiveSpending() public {
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, carol, 0, 1));
        vm.prank(carol);
        token.transferFrom(alice, bob, 1);
        assertState(0, 0);

        approveCarol(UNIT);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, carol, UNIT, UNIT + 1));
        vm.prank(carol);
        token.transferFrom(alice, bob, UNIT + 1);
        assertState(0, UNIT);
    }

    function test_DT10_BalanceFailureRollsBackAllowance() public {
        approveCarol(SUPPLY + 1);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, alice, SUPPLY, SUPPLY + 1)
        );
        vm.prank(carol);
        token.transferFrom(alice, bob, SUPPLY + 1);
        assertState(0, SUPPLY + 1);
    }

    function test_DT11_InfiniteAllowance() public {
        approveCarol(type(uint256).max);
        vm.prank(carol);
        assertTrue(token.transferFrom(alice, bob, UNIT));
        assertState(UNIT, type(uint256).max);
    }

    function test_DT12_ZeroRecipient() public {
        bytes memory invalidReceiver = abi.encodeWithSelector(IERC20Errors.ERC20InvalidReceiver.selector, address(0));
        vm.expectRevert(invalidReceiver);
        new DemoToken("Demo B", "DEMO-B", 1, address(0));

        vm.expectRevert(invalidReceiver);
        vm.prank(alice);
        token.transfer(address(0), 1);
        assertState(0, 0);

        approveCarol(1);
        vm.expectRevert(invalidReceiver);
        vm.prank(carol);
        token.transferFrom(alice, address(0), 1);
        assertState(0, 1);
    }

    function test_DT12_ZeroSpender() public {
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InvalidSpender.selector, address(0)));
        vm.prank(alice);
        token.approve(address(0), 1);
        assertEq(token.allowance(alice, address(0)), 0);
        assertState(0, 0);
    }

    function test_DT13_NoExternalSupplyControls() public {
        // Probe as deployer, funded holder and approved spender respectively.
        (bool minted,) = address(token).call(abi.encodeWithSignature("mint(address,uint256)", alice, 1));
        assertFalse(minted);
        vm.prank(alice);
        (bool burned,) = address(token).call(abi.encodeWithSignature("burn(uint256)", 1));
        assertFalse(burned);
        approveCarol(1);
        vm.prank(carol);
        (bool burnedFrom,) = address(token).call(abi.encodeWithSignature("burnFrom(address,uint256)", alice, 1));
        assertFalse(burnedFrom);
        assertState(0, 1);
    }

    function testFuzz_DT14_TransferConservation(uint256 amount) public {
        amount = bound(amount, 0, SUPPLY);
        vm.prank(alice);
        assertTrue(token.transfer(bob, amount));
        assertState(amount, 0);
    }

    function testFuzz_DT15_DelegatedTransferConservation(uint256 approved, uint256 amount) public {
        approved = bound(approved, 0, type(uint256).max - 1);
        amount = bound(amount, 0, approved < SUPPLY ? approved : SUPPLY);
        approveCarol(approved);
        vm.prank(carol);
        assertTrue(token.transferFrom(alice, bob, amount));
        assertState(amount, approved - amount);
    }
}
