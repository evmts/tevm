// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Original fixtures: a small rollup-like set of system contracts that depend on one another.
contract Registry {
    address public owner;
    uint256 public immutable homeChain;
    mapping(bytes32 => address) public entry;

    constructor(address bridge_, address oracle_) {
        owner = msg.sender;
        homeChain = block.chainid;
        entry["bridge"] = bridge_;
        entry["oracle"] = oracle_;
    }
}

contract FeeOracle {
    Registry public immutable registry;
    uint256 public immutable scalar;
    address public operator;

    constructor(Registry registry_, uint256 scalar_) {
        registry = registry_;
        scalar = scalar_;
        operator = registry_.owner();
    }

    function fee(uint256 amount) external view returns (uint256) {
        return amount * scalar / 10_000;
    }
}

contract Token {
    string public name;
    string public symbol;
    address public immutable minter;
    bytes32 public immutable domain;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;

    constructor(string memory name_, string memory symbol_, address minter_, address to, uint256 supply) {
        name = name_;
        symbol = symbol_;
        minter = minter_;
        domain = keccak256(abi.encode(name_, block.chainid, address(this)));
        totalSupply = supply;
        balanceOf[to] = supply;
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == minter, "not minter");
        totalSupply += amount;
        balanceOf[to] += amount;
    }
}

contract Escrow {
    address public immutable bridge;

    constructor() {
        bridge = msg.sender;
    }

    receive() external payable {}
}

contract Bridge {
    Token public immutable token;
    FeeOracle public immutable oracle;
    Escrow public immutable escrow;

    event Deposited(address indexed from, uint256 minted, uint256 fee);

    constructor(Registry registry_, Token token_) {
        token = token_;
        oracle = FeeOracle(registry_.entry("oracle"));
        require(oracle.operator() == msg.sender, "operator");
        escrow = new Escrow();
    }

    function deposit() external payable returns (uint256 minted) {
        uint256 cut = oracle.fee(msg.value);
        minted = msg.value - cut;
        (bool ok,) = address(escrow).call{value: msg.value}("");
        require(ok, "escrow");
        token.mint(msg.sender, minted);
        emit Deposited(msg.sender, minted, cut);
    }
}

contract VaultLogic {
    address public admin;
    uint256 public limit;

    function initialize(address admin_, uint256 limit_) external {
        require(admin == address(0), "initialized");
        admin = admin_;
        limit = limit_;
    }
}

contract Proxy {
    bytes32 private constant SLOT = bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1);

    constructor(address logic, bytes memory data) {
        bytes32 slot = SLOT;
        assembly { sstore(slot, logic) }
        (bool ok,) = logic.delegatecall(data);
        require(ok && logic.code.length > 0, "init");
    }

    fallback() external payable {
        bytes32 slot = SLOT;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), sload(slot), 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) { revert(0, returndatasize()) }
            return(0, returndatasize())
        }
    }
}

// Negative controls.
contract Refuses {
    error Nope(uint256 code);

    constructor() {
        revert Nope(7);
    }
}

contract SelfAware {
    uint256 public seen;

    constructor() {
        seen = address(this).code.length;
    }
}

contract SelfCaller {
    bool public ok;

    constructor() {
        (ok,) = address(this).call("");
    }
}

contract Clock {
    uint256 public immutable born = block.timestamp;
}

contract Needs {
    address public peer;

    constructor(Needs other) {
        peer = other.peer();
    }
}

contract Heavy {
    bytes32 public digest;

    constructor(uint256 rounds) {
        bytes32 d;
        for (uint256 i; i < rounds; ++i) d = keccak256(abi.encode(d, i));
        digest = d;
    }
}
