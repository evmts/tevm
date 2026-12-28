/**
 * Functions and errors shared by most token contracts: ERC-20, ERC-721, ERC-4626 and ERC-6093. Used when no verified
 * ABI is available.
 *
 * @example
 * ```js
 * import { commonAbi } from './commonAbi.js'
 *
 * commonAbi.length > 0 // true
 * ```
 */
export const commonAbi: readonly [{
    readonly name: "transfer";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "to";
    }, {
        readonly type: "uint256";
        readonly name: "amount";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly name: "transferFrom";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "from";
    }, {
        readonly type: "address";
        readonly name: "to";
    }, {
        readonly type: "uint256";
        readonly name: "amount";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly name: "approve";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "spender";
    }, {
        readonly type: "uint256";
        readonly name: "amount";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}, {
    readonly name: "balanceOf";
    readonly type: "function";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "account";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly name: "allowance";
    readonly type: "function";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "owner";
    }, {
        readonly type: "address";
        readonly name: "spender";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly name: "permit";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "owner";
    }, {
        readonly type: "address";
        readonly name: "spender";
    }, {
        readonly type: "uint256";
        readonly name: "value";
    }, {
        readonly type: "uint256";
        readonly name: "deadline";
    }, {
        readonly type: "uint8";
        readonly name: "v";
    }, {
        readonly type: "bytes32";
        readonly name: "r";
    }, {
        readonly type: "bytes32";
        readonly name: "s";
    }];
    readonly outputs: readonly [];
}, {
    readonly name: "deposit";
    readonly type: "function";
    readonly stateMutability: "payable";
    readonly inputs: readonly [];
    readonly outputs: readonly [];
}, {
    readonly name: "withdraw";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "uint256";
        readonly name: "amount";
    }];
    readonly outputs: readonly [];
}, {
    readonly name: "deposit";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "uint256";
        readonly name: "assets";
    }, {
        readonly type: "address";
        readonly name: "receiver";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly name: "redeem";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "uint256";
        readonly name: "shares";
    }, {
        readonly type: "address";
        readonly name: "receiver";
    }, {
        readonly type: "address";
        readonly name: "owner";
    }];
    readonly outputs: readonly [{
        readonly type: "uint256";
    }];
}, {
    readonly name: "safeTransferFrom";
    readonly type: "function";
    readonly stateMutability: "nonpayable";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "from";
    }, {
        readonly type: "address";
        readonly name: "to";
    }, {
        readonly type: "uint256";
        readonly name: "tokenId";
    }];
    readonly outputs: readonly [];
}, {
    readonly name: "multicall";
    readonly type: "function";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly type: "bytes[]";
        readonly name: "data";
    }];
    readonly outputs: readonly [{
        readonly type: "bytes[]";
    }];
}, {
    readonly name: "execute";
    readonly type: "function";
    readonly stateMutability: "payable";
    readonly inputs: readonly [{
        readonly type: "bytes";
        readonly name: "commands";
    }, {
        readonly type: "bytes[]";
        readonly name: "inputs";
    }, {
        readonly type: "uint256";
        readonly name: "deadline";
    }];
    readonly outputs: readonly [];
}, {
    readonly name: "ERC20InsufficientBalance";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "sender";
    }, {
        readonly type: "uint256";
        readonly name: "balance";
    }, {
        readonly type: "uint256";
        readonly name: "needed";
    }];
}, {
    readonly name: "ERC20InvalidSender";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "sender";
    }];
}, {
    readonly name: "ERC20InvalidReceiver";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "receiver";
    }];
}, {
    readonly name: "ERC20InsufficientAllowance";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "spender";
    }, {
        readonly type: "uint256";
        readonly name: "allowance";
    }, {
        readonly type: "uint256";
        readonly name: "needed";
    }];
}, {
    readonly name: "ERC20InvalidApprover";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "approver";
    }];
}, {
    readonly name: "ERC20InvalidSpender";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "spender";
    }];
}, {
    readonly name: "ERC721InvalidOwner";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "owner";
    }];
}, {
    readonly name: "ERC721NonexistentToken";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "uint256";
        readonly name: "tokenId";
    }];
}, {
    readonly name: "ERC721IncorrectOwner";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "sender";
    }, {
        readonly type: "uint256";
        readonly name: "tokenId";
    }, {
        readonly type: "address";
        readonly name: "owner";
    }];
}, {
    readonly name: "ERC721InsufficientApproval";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "operator";
    }, {
        readonly type: "uint256";
        readonly name: "tokenId";
    }];
}, {
    readonly name: "OwnableUnauthorizedAccount";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "account";
    }];
}, {
    readonly name: "AccessControlUnauthorizedAccount";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "account";
    }, {
        readonly type: "bytes32";
        readonly name: "neededRole";
    }];
}, {
    readonly name: "SafeERC20FailedOperation";
    readonly type: "error";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "token";
    }];
}, {
    readonly name: "ReentrancyGuardReentrantCall";
    readonly type: "error";
    readonly inputs: readonly [];
}, {
    readonly name: "EnforcedPause";
    readonly type: "error";
    readonly inputs: readonly [];
}, {
    readonly name: "FailedInnerCall";
    readonly type: "error";
    readonly inputs: readonly [];
}, {
    readonly name: "FailedCall";
    readonly type: "error";
    readonly inputs: readonly [];
}, {
    readonly name: "TransactionDeadlinePassed";
    readonly type: "error";
    readonly inputs: readonly [];
}, {
    readonly name: "TransferHelper__TransferFromFailed";
    readonly type: "error";
    readonly inputs: readonly [];
}];
//# sourceMappingURL=commonAbi.d.ts.map