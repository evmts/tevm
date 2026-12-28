import { parseAbi } from 'viem'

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
export const commonAbi = parseAbi([
	'function transfer(address to, uint256 amount) returns (bool)',
	'function transferFrom(address from, address to, uint256 amount) returns (bool)',
	'function approve(address spender, uint256 amount) returns (bool)',
	'function balanceOf(address account) view returns (uint256)',
	'function allowance(address owner, address spender) view returns (uint256)',
	'function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)',
	'function deposit() payable',
	'function withdraw(uint256 amount)',
	'function deposit(uint256 assets, address receiver) returns (uint256)',
	'function redeem(uint256 shares, address receiver, address owner) returns (uint256)',
	'function safeTransferFrom(address from, address to, uint256 tokenId)',
	'function multicall(bytes[] data) payable returns (bytes[])',
	'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
	'error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)',
	'error ERC20InvalidSender(address sender)',
	'error ERC20InvalidReceiver(address receiver)',
	'error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)',
	'error ERC20InvalidApprover(address approver)',
	'error ERC20InvalidSpender(address spender)',
	'error ERC721InvalidOwner(address owner)',
	'error ERC721NonexistentToken(uint256 tokenId)',
	'error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner)',
	'error ERC721InsufficientApproval(address operator, uint256 tokenId)',
	'error OwnableUnauthorizedAccount(address account)',
	'error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)',
	'error SafeERC20FailedOperation(address token)',
	'error ReentrancyGuardReentrantCall()',
	'error EnforcedPause()',
	'error FailedInnerCall()',
	'error FailedCall()',
	'error TransactionDeadlinePassed()',
	'error TransferHelper__TransferFromFailed()',
])
