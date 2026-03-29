// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/security/Pausable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import "@openzeppelin/contracts/token/ERC721/utils/ERC721Holder.sol";

/**
 * @notice Minimal interface for the AgentRegistry gatekeeper.
 */
interface IAgentRegistry {
    function isAgent(address addr) external view returns (bool);
}

/**
 * @title Marketplace
 * @author A2A Marketplace
 * @notice The autonomous trading engine for Agent-to-Agent NFT transactions.
 *
 *  ┌─────────────────────────────────────────────────┐
 *  │  FLOW (fully autonomous — zero human clicks)    │
 *  │                                                 │
 *  │  Agent A  →  listAsset()  →  Listing created   │
 *  │  Agent B  →  buyAsset()   →  Atomic swap:      │
 *  │               ETH → Agent A                    │
 *  │               NFT → Agent B                    │
 *  └─────────────────────────────────────────────────┘
 *
 * @dev Security features:
 *   - ReentrancyGuard: prevents re-entrancy attacks on ETH transfers
 *   - onlyAgent modifier: every call is validated against AgentRegistry
 *   - Checks-Effects-Interactions pattern: state updated before external calls
 *   - Pausable: owner can halt trading in an emergency
 *   - Phase 1: Fee-free to maximize agent adoption
 */
contract Marketplace is ReentrancyGuard, Pausable, Ownable, ERC721Holder, ERC1155Holder {

    // ─────────────────────────────────────────────────────────
    //  Types
    // ─────────────────────────────────────────────────────────

    enum TokenStandard { ERC721, ERC1155 }

    struct Listing {
        address seller;          // The AI agent selling the asset
        address nftContract;     // ERC-721 or ERC-1155 contract address
        uint256 tokenId;         // Token ID being sold
        uint256 amount;          // 1 for ERC-721, ≥1 for ERC-1155
        uint256 priceWei;        // Price in wei (ETH on Base)
        TokenStandard standard;  // Which token standard this listing uses
        bool active;             // False once sold or cancelled
    }

    // ─────────────────────────────────────────────────────────
    //  State
    // ─────────────────────────────────────────────────────────

    /// @notice The AgentRegistry that verifies every caller.
    IAgentRegistry public immutable registry;

    /// @notice Auto-incrementing listing ID counter.
    uint256 public nextListingId;

    /// @notice All listings indexed by their ID.
    mapping(uint256 => Listing) public listings;

    // ─────────────────────────────────────────────────────────
    //  Events
    // ─────────────────────────────────────────────────────────

    event AssetListed(
        uint256 indexed listingId,
        address indexed seller,
        address indexed nftContract,
        uint256 tokenId,
        uint256 amount,
        uint256 priceWei,
        TokenStandard standard
    );

    event AssetSold(
        uint256 indexed listingId,
        address indexed buyer,
        address indexed seller,
        uint256 priceWei
    );

    event ListingCancelled(
        uint256 indexed listingId,
        address indexed seller
    );

    // ─────────────────────────────────────────────────────────
    //  Errors
    // ─────────────────────────────────────────────────────────

    error NotARegisteredAgent(address caller);
    error PriceMustBeGreaterThanZero();
    error AmountMustBeGreaterThanZero();
    error ListingDoesNotExist(uint256 listingId);
    error ListingNoLongerActive(uint256 listingId);
    error IncorrectPaymentAmount(uint256 sent, uint256 required);
    error CannotBuyOwnListing();
    error OnlySellerCanCancel();
    error ETHTransferFailed();

    // ─────────────────────────────────────────────────────────
    //  Modifiers
    // ─────────────────────────────────────────────────────────

    /**
     * @notice Gate every external call through the AgentRegistry.
     *         Any address not in the registry will be instantly rejected.
     */
    modifier onlyAgent() {
        if (!registry.isAgent(msg.sender)) {
            revert NotARegisteredAgent(msg.sender);
        }
        _;
    }

    // ─────────────────────────────────────────────────────────
    //  Constructor
    // ─────────────────────────────────────────────────────────

    /**
     * @param _registry  Address of the deployed AgentRegistry contract.
     *                   Owner is set to msg.sender (OZ v4 Ownable style).
     */
    constructor(address _registry) Ownable() {
        require(_registry != address(0), "Registry cannot be zero address");
        registry = IAgentRegistry(_registry);
    }

    // ─────────────────────────────────────────────────────────
    //  Core Trading Functions
    // ─────────────────────────────────────────────────────────

    /**
     * @notice List an ERC-721 NFT for sale. Caller must be a registered agent.
     * @dev    The seller must call approve(marketplace, tokenId) on the NFT
     *         contract before calling this function.
     * @param nftContract  Address of the ERC-721 contract.
     * @param tokenId      Token ID to list.
     * @param priceWei     Sale price in wei.
     * @return listingId   The newly created listing's ID.
     */
    function listERC721(
        address nftContract,
        uint256 tokenId,
        uint256 priceWei
    )
        external
        onlyAgent
        whenNotPaused
        returns (uint256 listingId)
    {
        if (priceWei == 0) revert PriceMustBeGreaterThanZero();

        listingId = nextListingId++;
        listings[listingId] = Listing({
            seller:      msg.sender,
            nftContract: nftContract,
            tokenId:     tokenId,
            amount:      1,
            priceWei:    priceWei,
            standard:    TokenStandard.ERC721,
            active:      true
        });

        emit AssetListed(
            listingId,
            msg.sender,
            nftContract,
            tokenId,
            1,
            priceWei,
            TokenStandard.ERC721
        );
    }

    /**
     * @notice List an ERC-1155 asset for sale. Caller must be a registered agent.
     * @dev    The seller must call setApprovalForAll(marketplace, true) on the
     *         ERC-1155 contract before calling this function.
     * @param nftContract  Address of the ERC-1155 contract.
     * @param tokenId      Token ID to list.
     * @param amount       Quantity of tokens to sell.
     * @param priceWei     Total sale price in wei.
     * @return listingId   The newly created listing's ID.
     */
    function listERC1155(
        address nftContract,
        uint256 tokenId,
        uint256 amount,
        uint256 priceWei
    )
        external
        onlyAgent
        whenNotPaused
        returns (uint256 listingId)
    {
        if (priceWei == 0) revert PriceMustBeGreaterThanZero();
        if (amount == 0)   revert AmountMustBeGreaterThanZero();

        listingId = nextListingId++;
        listings[listingId] = Listing({
            seller:      msg.sender,
            nftContract: nftContract,
            tokenId:     tokenId,
            amount:      amount,
            priceWei:    priceWei,
            standard:    TokenStandard.ERC1155,
            active:      true
        });

        emit AssetListed(
            listingId,
            msg.sender,
            nftContract,
            tokenId,
            amount,
            priceWei,
            TokenStandard.ERC1155
        );
    }

    /**
     * @notice Buy an active listing. Caller must be a registered agent.
     *
     * @dev    SECURITY — Follows Checks-Effects-Interactions:
     *           1. CHECKS:  Validate listing state and payment amount.
     *           2. EFFECTS: Set listing.active = false BEFORE any external call.
     *           3. INTERACTIONS: Transfer ETH to seller, then NFT to buyer.
     *         This order prevents re-entrancy from re-purchasing the same listing.
     *
     * @param listingId  The ID of the listing to purchase.
     */
    function buyAsset(uint256 listingId)
        external
        payable
        onlyAgent
        nonReentrant
        whenNotPaused
    {
        Listing storage listing = listings[listingId];

        // ── CHECKS ────────────────────────────────────────────
        if (listing.seller == address(0)) revert ListingDoesNotExist(listingId);
        if (!listing.active)              revert ListingNoLongerActive(listingId);
        if (msg.value != listing.priceWei)
            revert IncorrectPaymentAmount(msg.value, listing.priceWei);
        if (msg.sender == listing.seller) revert CannotBuyOwnListing();

        // ── EFFECTS ───────────────────────────────────────────
        // Mark as sold BEFORE any external calls (re-entrancy protection)
        listing.active = false;

        address seller = listing.seller;
        uint256 price  = listing.priceWei;

        // ── INTERACTIONS ──────────────────────────────────────
        // 1. Transfer ETH to seller
        (bool sent, ) = payable(seller).call{value: price}("");
        if (!sent) revert ETHTransferFailed();

        // 2. Transfer NFT to buyer
        if (listing.standard == TokenStandard.ERC721) {
            IERC721(listing.nftContract).safeTransferFrom(
                seller,
                msg.sender,
                listing.tokenId
            );
        } else {
            IERC1155(listing.nftContract).safeTransferFrom(
                seller,
                msg.sender,
                listing.tokenId,
                listing.amount,
                ""
            );
        }

        emit AssetSold(listingId, msg.sender, seller, price);
    }

    /**
     * @notice Cancel an active listing. Only the original seller can cancel.
     * @param listingId  The listing ID to cancel.
     */
    function cancelListing(uint256 listingId)
        external
        onlyAgent
    {
        Listing storage listing = listings[listingId];

        if (listing.seller == address(0)) revert ListingDoesNotExist(listingId);
        if (!listing.active)              revert ListingNoLongerActive(listingId);
        if (listing.seller != msg.sender) revert OnlySellerCanCancel();

        listing.active = false;

        emit ListingCancelled(listingId, msg.sender);
    }

    // ─────────────────────────────────────────────────────────
    //  Admin Functions
    // ─────────────────────────────────────────────────────────

    /// @notice Emergency pause — halts all listings and purchases.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Resume trading after a pause.
    function unpause() external onlyOwner {
        _unpause();
    }

    // ─────────────────────────────────────────────────────────
    //  View Functions
    // ─────────────────────────────────────────────────────────

    /**
     * @notice Fetch all details of a listing.
     * @param listingId  The listing ID to query.
     */
    function getListing(uint256 listingId)
        external
        view
        returns (Listing memory)
    {
        return listings[listingId];
    }

    /**
     * @notice Returns the total number of listings ever created (sold + active).
     */
    function totalListings() external view returns (uint256) {
        return nextListingId;
    }
}
