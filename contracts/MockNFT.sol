// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MockNFT
 * @notice Simple ERC-721 used exclusively for local Hardhat testing.
 *         NOT deployed to any production or testnet environment.
 */
contract MockNFT is ERC721, Ownable {
    uint256 public nextTokenId;

    constructor() ERC721("MockAgentNFT", "AGENT") Ownable() {}

    /**
     * @notice Mint a new token to any address (testing only).
     * @param to  Recipient address.
     * @return tokenId  The minted token's ID.
     */
    function mint(address to) external onlyOwner returns (uint256 tokenId) {
        tokenId = nextTokenId++;
        _safeMint(to, tokenId);
    }

    /**
     * @notice Mint a batch of tokens (handy for test setup).
     * @param to     Recipient address.
     * @param count  Number of tokens to mint.
     */
    function mintBatch(address to, uint256 count) external onlyOwner {
        for (uint256 i = 0; i < count; ) {
            _safeMint(to, nextTokenId++);
            unchecked { ++i; }
        }
    }
}
