// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
// Thin deployable shells. All checks under test live in the published OpenZeppelin sources.
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {ERC20Capped} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

contract Token is ERC20, ERC20Pausable, ERC20Capped, Ownable {
    constructor() ERC20("T", "T") ERC20Capped(10_000) Ownable(msg.sender) {}
    function mint(address to, uint256 amount) external onlyOwner { _mint(to, amount); }
    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }
    function _update(address a, address b, uint256 v) internal override(ERC20, ERC20Pausable, ERC20Capped) { super._update(a, b, v); }
}
contract Shares is ERC4626 { constructor(IERC20 t) ERC4626(t) ERC20("S", "S") {} }
contract Nft is ERC721 { constructor() ERC721("N", "N") {} function mint(address to, uint256 id) external { _mint(to, id); } }
contract Roles is AccessControl {
    bytes32 public constant KEEPER = keccak256("KEEPER");
    constructor() { _grantRole(DEFAULT_ADMIN_ROLE, msg.sender); }
    function keep() external view onlyRole(KEEPER) returns (uint256) { return 1; }
}
contract Delay is TimelockController { constructor(address[] memory a) TimelockController(100, a, a, msg.sender) {} }
