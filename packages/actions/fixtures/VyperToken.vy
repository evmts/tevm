# pragma version ^0.4.0
# Minimal Vyper token. Vyper hashes HashMap keys as keccak256(slot . key), the reverse of Solidity.

name: public(String[32])
symbol: public(String[8])
balanceOf: public(HashMap[address, uint256])


@deploy
def __init__():
    self.balanceOf[msg.sender] = 1000
