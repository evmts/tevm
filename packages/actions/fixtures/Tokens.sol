// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Minimal ERC-20 whose balance mapping slot is set by the padding contract inherited before it.
abstract contract Erc20 {
	mapping(address => uint256) public balanceOf;
	mapping(address => mapping(address => uint256)) public allowance;

	event Transfer(address indexed from, address indexed to, uint256 value);
	event Approval(address indexed owner, address indexed spender, uint256 value);

	error Insufficient(uint256 available, uint256 required);

	constructor() {
		balanceOf[msg.sender] = 1000 ether;
		emit Transfer(address(0), msg.sender, 1000 ether);
	}

	function transfer(address to, uint256 value) external returns (bool) {
		_move(msg.sender, to, value);
		return true;
	}

	function approve(address spender, uint256 value) external returns (bool) {
		allowance[msg.sender][spender] = value;
		emit Approval(msg.sender, spender, value);
		return true;
	}

	function transferFrom(address from, address to, uint256 value) external returns (bool) {
		uint256 allowed = allowance[from][msg.sender];
		require(allowed >= value, "ERC20: insufficient allowance");
		allowance[from][msg.sender] = allowed - value;
		_move(from, to, value);
		return true;
	}

	function inverse(uint256 value) external pure returns (uint256) {
		return 1 / value;
	}

	function _move(address from, address to, uint256 value) private {
		uint256 available = balanceOf[from];
		if (available < value) revert Insufficient(available, value);
		balanceOf[from] = available - value;
		balanceOf[to] += value;
		emit Transfer(from, to, value);
	}
}

contract Pad3 {
	uint256[3] private pad;
}

contract Pad9 {
	uint256[9] private pad;
}

/// Balances at slot 0, like OpenZeppelin v4 and Solmate-derived tokens without earlier state.
contract Token0 is Erc20 {}

/// Balances at slot 3, like WETH9 (name, symbol, decimals precede balanceOf).
contract Token3 is Pad3, Erc20 {}

/// Balances at slot 9, like Circle's FiatToken (USDC).
contract Token9 is Pad9, Erc20 {}

/// ERC-7201 namespaced balances, discoverable only through the access list.
contract NamespacedToken {
	bytes32 private constant LOCATION = keccak256("tevm.fixtures.erc20.balances");

	function balanceOf(address holder) external view returns (uint256 amount) {
		bytes32 slot = keccak256(abi.encode(holder, LOCATION));
		assembly {
			amount := sload(slot)
		}
	}
}

/// balanceOf ignores storage, so no slot can be discovered.
contract ConstantToken {
	function balanceOf(address) external pure returns (uint256) {
		return 7;
	}
}

/// Emits ERC-721 Transfer events.
contract Nft {
	event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);

	function mint(address to, uint256 tokenId) external {
		emit Transfer(address(0), to, tokenId);
	}
}
