// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IToken {
	function mint(address to, uint256 amount) external;
	function transfer(address to, uint256 amount) external;
}

/// Failures that depend on block values, on other accounts, or on calls next to the failing one.
contract Probe {
	error BlockNumber(uint256 seen);

	uint256 public counter = 1;
	uint256[] public values;
	mapping(address => uint256) public balanceOf;

	/// Looks like a token, and fails for a reason that no balance fixes.
	function transfer(address, uint256) external pure {
		revert("paused");
	}

	function pay(address payable to) external {
		(bool ok, ) = to.call{ value: 1 }("");
		require(ok, "pay failed");
	}

	function mintThenTransfer(IToken token, address to, uint256 minted, uint256 moved) external {
		token.mint(address(this), minted);
		token.transfer(to, moved);
	}

	function touch() external {
		counter = counter + 1;
	}

	/// Passes an error on after another call that succeeds.
	function passOn(address target, bytes calldata data) external {
		(bool ok, bytes memory result) = target.call(data);
		this.touch();
		if (!ok) {
			assembly {
				revert(add(result, 32), mload(result))
			}
		}
	}

	function store(uint256 count) external {
		for (uint256 i = 0; i < count; i++) values.push(i + 1);
	}

	function sumAndFail() external view {
		uint256 sum;
		for (uint256 i = 0; i < values.length; i++) sum += values[i];
		require(sum == 0, "sum");
	}

	function ask(address target) external view {
		(bool ok, ) = target.staticcall("");
		require(ok, "no answer");
	}

	function checkOldHash() external view {
		require(blockhash(block.number - 2) == bytes32(uint256(1)), "old hash");
	}

	function failWithNumber() external view {
		revert BlockNumber(block.number);
	}

	function checkBlob() external view {
		bytes32 first;
		assembly {
			first := blobhash(0)
		}
		require(first == 0, "has a blob");
		revert("no blob");
	}
}
