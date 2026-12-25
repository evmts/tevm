// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Original workload contracts for PORT-4013. They reproduce the *shape* of the
// state access that fork users hit (proxies, registries, oracles, routers), not
// any deployed protocol.

interface IToken {
    function balanceOf(address) external view returns (uint256);
    function decimals() external view returns (uint8);
}

contract TokenLogic {
    mapping(address => uint256) internal balances;
    uint8 internal dec;
    uint256 public total;

    function seed(address who, uint256 amount, uint8 d) external {
        balances[who] = amount;
        dec = d;
        total += amount;
    }

    function balanceOf(address who) external view returns (uint256) {
        return balances[who];
    }

    function decimals() external view returns (uint8) {
        return dec;
    }

    function move(address from, address to, uint256 amount) external {
        require(balances[from] >= amount, "balance");
        balances[from] -= amount;
        balances[to] += amount;
    }
}

/// Upgradeable-style proxy: every call first loads the implementation address.
contract Proxy {
    bytes32 internal constant IMPL = keccak256("port4013.implementation");

    constructor(address impl) {
        bytes32 slot = IMPL;
        assembly {
            sstore(slot, impl)
        }
    }

    fallback() external payable {
        bytes32 slot = IMPL;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), sload(slot), 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) {
                revert(0, returndatasize())
            }
            return(0, returndatasize())
        }
    }
}

contract Oracle {
    struct Feed {
        uint128 price;
        uint64 updated;
        bool paused;
    }

    mapping(address => Feed) public feeds;

    function set(address token, uint128 price) external {
        feeds[token] = Feed(price, 1, false);
    }

    function priceOf(address token) external view returns (uint256) {
        Feed memory f = feeds[token];
        require(!f.paused, "paused");
        require(f.price != 0, "no price");
        return f.price;
    }
}

/// Task 1: "what is this wallet worth?" The token list itself lives on chain.
contract Portfolio {
    address[] public tokens;
    Oracle public oracle;

    constructor(Oracle o) {
        oracle = o;
    }

    function add(address t) external {
        tokens.push(t);
    }

    function value(address who) external view returns (uint256 sum, uint256 held) {
        uint256 n = tokens.length;
        for (uint256 i; i < n; ++i) {
            IToken t = IToken(tokens[i]);
            uint256 b = t.balanceOf(who);
            if (b == 0) continue;
            sum += (b * oracle.priceOf(address(t))) / (10 ** t.decimals());
            ++held;
        }
    }
}

/// Task 2: a swap across pools whose liquidity sits in discrete bins.
contract BinPool {
    address public tokenA;
    address public tokenB;
    uint256 public active;
    mapping(uint256 => uint256) public bins;
    uint256 public feeGrowth;

    constructor(address a, address b, uint256 start, uint256 count, uint256 depth) {
        tokenA = a;
        tokenB = b;
        active = start;
        for (uint256 i; i < count; ++i) bins[start + i] = depth + i * 7;
    }

    function swap(address who, uint256 amountIn) external returns (uint256 out) {
        TokenLogic(tokenA).move(who, address(this), amountIn);
        uint256 bin = active;
        uint256 left = amountIn;
        while (left != 0) {
            uint256 depth = bins[bin];
            require(depth != 0, "liquidity");
            uint256 used = left < depth ? left : depth;
            out += (used * 997) / (1000 + (bin % 5));
            bins[bin] = depth - used;
            left -= used;
            if (left != 0) ++bin;
        }
        active = bin;
        feeGrowth += amountIn - out;
        TokenLogic(tokenB).move(address(this), who, out);
    }
}

contract Router {
    BinPool[] public hops;

    function add(BinPool p) external {
        hops.push(p);
    }

    function swap(uint256 amount, uint256 minOut) external returns (uint256) {
        for (uint256 i; i < hops.length; ++i) amount = hops[i].swap(msg.sender, amount);
        require(amount >= minOut, "slippage");
        return amount;
    }
}

/// Adverse: each load's address depends on the previous load. No parallelism exists.
contract Chain {
    mapping(uint256 => uint256) public next;

    constructor(uint256 n) {
        uint256 at = 1;
        for (uint256 i; i < n; ++i) {
            uint256 to = uint256(keccak256(abi.encode(at, i)));
            next[at] = to;
            at = to;
        }
    }

    function walk() external view returns (uint256 at, uint256 steps) {
        at = 1;
        while (next[at] != 0) {
            at = next[at];
            ++steps;
        }
    }
}

/// Adverse: an unknown flag chooses between two large, disjoint slot sets.
contract Fork {
    bool public left;
    uint256[64] public a;
    uint256[64] public b;

    constructor() {
        for (uint256 i; i < 64; ++i) {
            a[i] = i + 1;
            b[i] = (i + 1) * 1000;
        }
    }

    function read() external view returns (uint256 s) {
        if (left) for (uint256 i; i < 12; ++i) s += a[i];
        else for (uint256 i; i < 12; ++i) s += b[i];
    }
}

/// Adverse: computation dominates and almost no state is read.
contract Compute {
    uint256 public seed = 7;

    function spin(uint256 n) external view returns (uint256 x) {
        x = seed;
        unchecked {
            for (uint256 i; i < n; ++i) x = x * 6364136223846793005 + i;
        }
    }
}

/// Deployed only on the local fork, so no upstream node knows it.
contract LocalAgent {
    Portfolio public immutable portfolio;
    Router public immutable router;

    constructor(Portfolio p, Router r) {
        portfolio = p;
        router = r;
    }

    function plan(address who) external view returns (uint256 sum, uint256 held) {
        (sum, held) = portfolio.value(who);
        require(held != 0, "empty");
    }
}
