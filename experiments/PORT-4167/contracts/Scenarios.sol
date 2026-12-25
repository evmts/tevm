// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract Coin {
    error InsufficientBalance(uint256 have, uint256 need);
    error Opaque();
    address public owner;
    bool public paused;
    uint64 public cap;
    mapping(address => uint256) public balances;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public supply;

    constructor() { owner = msg.sender; cap = 1000; }
    function mint(address to, uint256 amount) external { balances[to] += amount; supply += amount; }
    function setPaused(bool p) external { paused = p; }
    function approve(address who, uint256 amount) external { allowance[msg.sender][who] = amount; }
    function transferLoud(address to, uint256 amount) external {
        if (balances[msg.sender] < amount) revert InsufficientBalance(balances[msg.sender], amount);
        balances[msg.sender] -= amount; balances[to] += amount;
    }
    function transferQuiet(address to, uint256 amount) external {
        require(balances[msg.sender] >= amount);
        balances[msg.sender] -= amount; balances[to] += amount;
    }
    function transferPanic(address to, uint256 amount) external { balances[msg.sender] -= amount; balances[to] += amount; }
    function transferFalse(address to, uint256 amount) external returns (bool) {
        if (balances[msg.sender] < amount) return false;
        balances[msg.sender] -= amount; balances[to] += amount;
        return true;
    }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        require(!paused, "PAUSED");
        require(allowance[from][msg.sender] >= amount, "ALLOWANCE");
        require(balances[from] >= amount, "BALANCE");
        allowance[from][msg.sender] -= amount; balances[from] -= amount; balances[to] += amount;
        return true;
    }
    function adminOnly() external view returns (uint256) { if (msg.sender != owner) revert Opaque(); return 1; }
    function underCap(uint64 x) external view returns (uint256) { require(x <= cap, "CAP"); return x; }
}

contract Desk {
    error StepFailed();
    struct Lock { uint128 amount; uint64 unlock; bool open; }
    Coin public coin;
    uint256 public price = 3 gwei;
    uint256 public reserveIn = 1_000_000;
    uint256 public reserveOut = 5_000_000;
    mapping(address => Lock) public locks;
    uint256[] public weights;
    bytes32 public commitment;

    constructor(Coin c) payable { coin = c; weights.push(10); weights.push(20); weights.push(30); }
    function lock(uint128 amount, uint64 unlock) external { locks[msg.sender] = Lock(amount, unlock, true); }
    function commit(bytes32 c) external { commitment = c; }

    function pull(uint256 amount) external { coin.transferFrom(msg.sender, address(this), amount); }
    function pullHidden(uint256 amount) external {
        (bool ok,) = address(coin).call(abi.encodeCall(Coin.transferFrom, (msg.sender, address(this), amount)));
        if (!ok) revert StepFailed();
    }
    function payFalse(address to, uint256 amount) external { require(coin.transferFalse(to, amount), "PAY"); }
    /// An inner call fails and is handled; the revert that matters is the unrelated one after it.
    function decoy(uint256 qty) external view returns (uint256) {
        try coin.adminOnly() returns (uint256) {} catch {}
        require(qty <= weights.length * 7, "QTY");
        return qty;
    }
    function release() external view returns (uint256) {
        Lock memory l = locks[msg.sender];
        if (block.timestamp < l.unlock) revert StepFailed();
        return l.amount;
    }
    function buy(uint256 qty) external payable returns (uint256) { require(msg.value >= qty * price, "UNDERPAID"); return qty; }
    function swap(uint256 amountIn, uint256 minOut) external view returns (uint256 out) {
        out = (amountIn * 997 * reserveOut) / (reserveIn * 1000 + amountIn * 997);
        require(out >= minOut, "SLIPPAGE");
    }
    function weightAt(uint256 i) external view returns (uint256) { return weights[i]; }
    function sumBelow(uint256 limit) external view returns (uint256 sum) {
        for (uint256 i; i < weights.length; i++) sum += weights[i];
        require(sum < limit, "SUM");
    }
    function payout(address payable to, uint256 amount) external { (bool ok,) = to.call{value: amount}(""); require(ok, "PAYOUT"); }
    function reveal(uint256 secret) external view returns (uint256) { require(keccak256(abi.encode(secret)) == commitment, "REVEAL"); return secret; }
    function disabled() external pure { revert("DISABLED"); }
    function ghost(Coin other, uint256 amount) external { other.transferFrom(msg.sender, address(this), amount); }
    function burn(uint256 rounds) external view returns (uint256 x) { for (uint256 i; i < rounds; i++) x += weights[i % 3]; }
    function burnThen(uint256 rounds, uint256 limit) external view { uint256 x; for (uint256 i; i < rounds; i++) x += weights[i % 3]; require(x < limit, "LONG"); }
}

contract Proxy {
    bytes32 constant SLOT = bytes32(uint256(keccak256("experiment.proxy.impl")) - 1);
    constructor(address impl) { bytes32 s = SLOT; assembly { sstore(s, impl) } }
    fallback() external payable {
        bytes32 s = SLOT;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), sload(s), 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) { revert(0, returndatasize()) }
            return(0, returndatasize())
        }
    }
}
