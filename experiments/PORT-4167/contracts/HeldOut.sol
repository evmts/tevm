// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
// Thin shells over packages that were not looked at until the source under test was frozen.
import {ERC20 as SoladyERC20} from "solady/src/tokens/ERC20.sol";
import {ERC4626 as SoladyVault} from "solady/src/tokens/ERC4626.sol";
import {Ownable as SoladyOwnable} from "solady/src/auth/Ownable.sol";
import {SafeTransferLib} from "solady/src/utils/SafeTransferLib.sol";
import {ERC20 as SolmateERC20} from "solmate/src/tokens/ERC20.sol";
import {ERC721 as SolmateERC721} from "solmate/src/tokens/ERC721.sol";
import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {VestingWalletCliff, VestingWallet} from "@openzeppelin/contracts/finance/VestingWalletCliff.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {ERC20 as OzERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

contract Sol is SoladyERC20, SoladyOwnable {
    constructor() { _initializeOwner(msg.sender); }
    function name() public pure override returns (string memory) { return "S"; }
    function symbol() public pure override returns (string memory) { return "S"; }
    function mint(address to, uint256 amount) external onlyOwner { _mint(to, amount); }
}
contract SolVault is SoladyVault {
    address immutable token;
    constructor(address t) { token = t; }
    function asset() public view override returns (address) { return token; }
    function name() public pure override returns (string memory) { return "V"; }
    function symbol() public pure override returns (string memory) { return "V"; }
}
contract Mate is SolmateERC20("M", "M", 18) { function mint(address to, uint256 amount) external { _mint(to, amount); } }
contract MateNft is SolmateERC721("M", "M") {
    function tokenURI(uint256) public pure override returns (string memory) { return ""; }
    function mint(address to, uint256 id) external { _mint(to, id); }
}
contract Multi is ERC1155("") { function mint(address to, uint256 id, uint256 n) external { _mint(to, id, n, ""); } }
contract Puller { function pull(address token, address from, uint256 amount) external { SafeTransferLib.safeTransferFrom(token, from, address(this), amount); } }
contract Auction {
    struct Bid { address who; uint96 amount; }
    Bid public top; uint32 public closes; uint16 public minStepBps = 500;
    constructor(uint32 c) { closes = c; }
    function bid() external payable {
        require(block.timestamp < closes, "CLOSED");
        require(msg.value >= uint256(top.amount) + uint256(top.amount) * minStepBps / 10_000, "LOW_BID");
        top = Bid(msg.sender, uint96(msg.value));
    }
}
