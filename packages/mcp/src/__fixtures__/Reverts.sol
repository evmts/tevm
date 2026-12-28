// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Vault {
	error InsufficientShares(address owner, uint256 available, uint256 required);

	mapping(address => uint256) public shares;

	function deposit() external payable {
		shares[msg.sender] += msg.value;
	}

	function drain(address owner) external {
		shares[owner] = 0;
	}

	function redeem(address owner, uint256 amount) external returns (uint256 left) {
		uint256 available = shares[owner];
		if (available < amount) revert InsufficientShares(owner, available, amount);
		left = available - amount;
		shares[owner] = left;
	}
}

contract Router {
	uint256 public counter;
	uint256[] public values;

	function redeemVia(Vault vault, uint256 amount) external {
		counter++;
		vault.redeem(msg.sender, amount);
	}

	function redeemMasked(Vault vault, uint256 amount) external {
		(bool ok, ) = address(vault).call(abi.encodeCall(vault.redeem, (msg.sender, amount)));
		require(ok, "redeem failed");
	}

	function redeemHandled(Vault vault, uint256 amount) external {
		(bool ok, ) = address(vault).call(abi.encodeCall(vault.redeem, (msg.sender, amount)));
		if (!ok) counter++;
		this.fail("own reason");
	}

	function fail(string calldata reason) external pure {
		revert(reason);
	}

	function beforeDeadline(uint256 deadline) external {
		require(block.timestamp <= deadline, "expired");
		counter++;
	}

	function fill(uint256 count) external {
		for (uint256 i = 0; i < count; i++) values.push(i + 1);
	}

	function at(uint256 index) external view returns (uint256) {
		return values[index];
	}

	function silent() external pure {
		revert();
	}

	function checkParent(bytes32 expected) external view {
		require(blockhash(block.number - 1) == expected, "wrong parent");
		revert("right parent");
	}
}

contract Proxy {
	address public immutable implementation;

	constructor(address target) {
		implementation = target;
	}

	fallback() external payable {
		address target = implementation;
		assembly {
			calldatacopy(0, 0, calldatasize())
			let ok := delegatecall(gas(), target, 0, calldatasize(), 0, 0)
			returndatacopy(0, 0, returndatasize())
			if iszero(ok) { revert(0, returndatasize()) }
			return(0, returndatasize())
		}
	}
}
