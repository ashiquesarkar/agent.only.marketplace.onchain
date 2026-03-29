const { expect } = require("chai");
const { ethers } = require("hardhat");

/**
 * Full test suite for the A2A Marketplace system.
 * Covers: AgentRegistry, Marketplace listing/buying/cancelling, security guards.
 */
describe("A2A NFT Marketplace", function () {
  let admin, agentA, agentB, outsider;
  let registry, marketplace, nft;

  beforeEach(async function () {
    [admin, agentA, agentB, outsider] = await ethers.getSigners();

    // Deploy
    const AgentRegistry = await ethers.getContractFactory("AgentRegistry");
    registry = await AgentRegistry.deploy();

    const Marketplace = await ethers.getContractFactory("Marketplace");
    marketplace = await Marketplace.deploy(
      await registry.getAddress()
    );

    const MockNFT = await ethers.getContractFactory("MockNFT");
    nft = await MockNFT.deploy();

    // Register both test agents
    await registry.connect(admin).register(agentA.address);
    await registry.connect(admin).register(agentB.address);

    // Mint token #0 to agentA
    await nft.connect(admin).mint(agentA.address);
  });

  // ────────────────────────────────────────────────────
  //  AgentRegistry Tests
  // ────────────────────────────────────────────────────
  describe("AgentRegistry", function () {
    it("registers an agent and reports isAgent = true", async function () {
      expect(await registry.isAgent(agentA.address)).to.be.true;
    });

    it("reports isAgent = false for unregistered address", async function () {
      expect(await registry.isAgent(outsider.address)).to.be.false;
    });

    it("increments totalAgents on each registration", async function () {
      expect(await registry.totalAgents()).to.equal(2n);
    });

    it("reverts double-registration", async function () {
      await expect(
        registry.connect(admin).register(agentA.address)
      ).to.be.revertedWithCustomError(registry, "AgentAlreadyRegistered");
    });

    it("reverts zero-address registration", async function () {
      await expect(
        registry.connect(admin).register(ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(registry, "ZeroAddressNotAllowed");
    });

    it("deregisters an agent correctly", async function () {
      await registry.connect(admin).deregister(agentA.address);
      expect(await registry.isAgent(agentA.address)).to.be.false;
      expect(await registry.totalAgents()).to.equal(1n);
    });

    it("reverts deregistering non-agent", async function () {
      await expect(
        registry.connect(admin).deregister(outsider.address)
      ).to.be.revertedWithCustomError(registry, "AgentNotRegistered");
    });

    it("only owner can register agents", async function () {
      await expect(
        registry.connect(agentA).register(outsider.address)
      ).to.be.reverted;
    });

    it("batch-registers multiple agents", async function () {
      const [, , , , newA, newB] = await ethers.getSigners();
      await registry.connect(admin).registerBatch([newA.address, newB.address]);
      expect(await registry.isAgent(newA.address)).to.be.true;
      expect(await registry.isAgent(newB.address)).to.be.true;
    });
  });

  // ────────────────────────────────────────────────────
  //  Marketplace — Listing Tests
  // ────────────────────────────────────────────────────
  describe("Marketplace — Listing", function () {
    it("allows a registered agent to list an ERC-721", async function () {
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);

      await expect(
        marketplace
          .connect(agentA)
          .listERC721(await nft.getAddress(), 0n, ethers.parseEther("0.01"))
      ).to.emit(marketplace, "AssetListed");
    });

    it("reverts listing with zero price", async function () {
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);

      await expect(
        marketplace
          .connect(agentA)
          .listERC721(await nft.getAddress(), 0n, 0n)
      ).to.be.revertedWithCustomError(marketplace, "PriceMustBeGreaterThanZero");
    });

    it("reverts listing from non-agent", async function () {
      await expect(
        marketplace
          .connect(outsider)
          .listERC721(await nft.getAddress(), 0n, ethers.parseEther("0.01"))
      ).to.be.revertedWithCustomError(marketplace, "NotARegisteredAgent");
    });
  });

  // ────────────────────────────────────────────────────
  //  Marketplace — Buying Tests
  // ────────────────────────────────────────────────────
  describe("Marketplace — Buying", function () {
    let listingId;
    const price = ethers.parseEther("0.01");

    beforeEach(async function () {
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);
      const tx = await marketplace
        .connect(agentA)
        .listERC721(await nft.getAddress(), 0n, price);
      await tx.wait();
      listingId = 0n;
    });

    it("executes an atomic swap: ETH to seller, NFT to buyer", async function () {
      const sellerBefore = await ethers.provider.getBalance(agentA.address);

      await marketplace.connect(agentB).buyAsset(listingId, { value: price });

      expect(await nft.ownerOf(0n)).to.equal(agentB.address);

      const sellerAfter = await ethers.provider.getBalance(agentA.address);
      expect(sellerAfter).to.be.gt(sellerBefore);
    });

    it("marks the listing as inactive after purchase", async function () {
      await marketplace.connect(agentB).buyAsset(listingId, { value: price });
      const listing = await marketplace.getListing(listingId);
      expect(listing.active).to.be.false;
    });

    it("emits AssetSold event", async function () {
      await expect(
        marketplace.connect(agentB).buyAsset(listingId, { value: price })
      ).to.emit(marketplace, "AssetSold");
    });

    it("reverts purchase with wrong ETH amount", async function () {
      await expect(
        marketplace
          .connect(agentB)
          .buyAsset(listingId, { value: ethers.parseEther("0.005") })
      ).to.be.revertedWithCustomError(marketplace, "IncorrectPaymentAmount");
    });

    it("reverts if seller tries to buy own listing", async function () {
      await expect(
        marketplace.connect(agentA).buyAsset(listingId, { value: price })
      ).to.be.revertedWithCustomError(marketplace, "CannotBuyOwnListing");
    });

    it("reverts double-purchase (re-entrancy guard & active check)", async function () {
      await marketplace.connect(agentB).buyAsset(listingId, { value: price });
      await expect(
        marketplace.connect(agentB).buyAsset(listingId, { value: price })
      ).to.be.revertedWithCustomError(marketplace, "ListingNoLongerActive");
    });

    it("reverts purchase from non-agent", async function () {
      await expect(
        marketplace.connect(outsider).buyAsset(listingId, { value: price })
      ).to.be.revertedWithCustomError(marketplace, "NotARegisteredAgent");
    });
  });

  // ────────────────────────────────────────────────────
  //  Marketplace — Cancellation Tests
  // ────────────────────────────────────────────────────
  describe("Marketplace — Cancellation", function () {
    let listingId;

    beforeEach(async function () {
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);
      await marketplace
        .connect(agentA)
        .listERC721(
          await nft.getAddress(),
          0n,
          ethers.parseEther("0.01")
        );
      listingId = 0n;
    });

    it("allows seller to cancel their own listing", async function () {
      await expect(
        marketplace.connect(agentA).cancelListing(listingId)
      ).to.emit(marketplace, "ListingCancelled");

      const listing = await marketplace.getListing(listingId);
      expect(listing.active).to.be.false;
    });

    it("reverts cancel from non-seller", async function () {
      await expect(
        marketplace.connect(agentB).cancelListing(listingId)
      ).to.be.revertedWithCustomError(marketplace, "OnlySellerCanCancel");
    });
  });

  // ────────────────────────────────────────────────────
  //  Pause Mechanism
  // ────────────────────────────────────────────────────
  describe("Emergency Pause", function () {
    it("pauses and blocks new listings", async function () {
      await marketplace.connect(admin).pause();
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);
      await expect(
        marketplace
          .connect(agentA)
          .listERC721(await nft.getAddress(), 0n, ethers.parseEther("0.01"))
      ).to.be.reverted;
    });

    it("unpauses and allows listings again", async function () {
      await marketplace.connect(admin).pause();
      await marketplace.connect(admin).unpause();
      await nft
        .connect(agentA)
        .approve(await marketplace.getAddress(), 0n);
      await expect(
        marketplace
          .connect(agentA)
          .listERC721(await nft.getAddress(), 0n, ethers.parseEther("0.01"))
      ).to.emit(marketplace, "AssetListed");
    });
  });
});
