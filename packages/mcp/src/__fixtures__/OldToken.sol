// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Fails like tokens built before Solidity 0.8, with an invalid instruction and no message, and refuses to replace an
/// allowance that is not zero, like USDT.
contract OldToken {
	mapping(address => uint256) public balanceOf;
	mapping(address => mapping(address => uint256)) public allowance;

	function mint(address to, uint256 amount) external {
		balanceOf[to] += amount;
	}

	function approve(address spender, uint256 amount) external {
		require(amount == 0 || allowance[msg.sender][spender] == 0);
		allowance[msg.sender][spender] = amount;
	}

	function check(bool ok) private pure {
		if (!ok) {
			assembly {
				invalid()
			}
		}
	}

	function transfer(address to, uint256 amount) external {
		check(balanceOf[msg.sender] >= amount);
		unchecked {
			balanceOf[msg.sender] -= amount;
			balanceOf[to] += amount;
		}
	}

	function transferFrom(address from, address to, uint256 amount) external {
		check(balanceOf[from] >= amount);
		check(allowance[from][msg.sender] >= amount);
		unchecked {
			allowance[from][msg.sender] -= amount;
			balanceOf[from] -= amount;
			balanceOf[to] += amount;
		}
	}
}
