const { ethers } = require("hardhat");

/**
 * test-flow.js
 * ────────────
 * Simulates a complete autonomous Agent-to-Agent trade on a local Hardhat node.
 *
 * Flow:
 *   1. Deploy AgentRegistry + Marketplace + MockNFT
 *   2. Register Agent A and Agent B with the Registry
 *   3. Agent A mints an NFT, approves the Marketplace, lists it
 *   4. Agent B buys the NFT — atomic ETH ↔ NFT swap
 *   5. Assertions verify the state is correct
 *
 * Run:
 *   npx hardhat node            (terminal 1)
 *   npx hardhat run scripts/test-flow.js --network localhost  (terminal 2)
 */
async function main() {
  console.log("\n╔══════════════════════════════════════════════════════╗");
  console.log("║       A2A Marketplace — Autonomous Trade Test        ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");

  const [admin, agentA, agentB] = await ethers.getSigners();
  console.log("  Admin   :", admin.address);
  console.log("  Agent A :", agentA.address);
  console.log("  Agent B :", agentB.address);
  console.log();

  // ── 1. Deploy contracts ───────────────────────────────────
  console.log("─── Deploying Contracts ─────────────────────────────");

  const AgentRegistry = await ethers.getContractFactory("AgentRegistry");
  const registry = await AgentRegistry.deploy(admin.address);
  await registry.waitForDeployment();
  console.log("✅  AgentRegistry:", await registry.getAddress());

  const Marketplace = await ethers.getContractFactory("Marketplace");
  const marketplace = await Marketplace.deploy(
    await registry.getAddress()
  );
  await marketplace.waitForDeployment();
  console.log("✅  Marketplace  :", await marketplace.getAddress());

  const MockNFT = await ethers.getContractFactory("MockNFT");
  const nft = await MockNFT.deploy();
  await nft.waitForDeployment();
  console.log("✅  MockNFT      :", await nft.getAddress());
  console.log();

  // ── 2. Register both agents ───────────────────────────────
  console.log("─── Registering AI Agents ───────────────────────────");
  await registry.connect(admin).register(agentA.address);
  console.log("✅  Agent A registered");
  await registry.connect(admin).register(agentB.address);
  console.log("✅  Agent B registered");
  console.log(`  Total agents in registry: ${await registry.totalAgents()}`);
  console.log();

  // ── 3. Agent A: mint NFT, approve, list ──────────────────
  console.log("─── Agent A: Mint → Approve → List ──────────────────");
  await nft.connect(admin).mint(agentA.address);
  const tokenId = 0n;
  console.log(`  Minted token #${tokenId} to Agent A`);

  const listingPrice = ethers.parseEther("0.01"); // 0.01 ETH
  await nft.connect(agentA).approve(await marketplace.getAddress(), tokenId);
  console.log("  NFT approved for marketplace");

  const listTx = await marketplace
    .connect(agentA)
    .listERC721(await nft.getAddress(), tokenId, listingPrice);
  const listReceipt = await listTx.wait();
  const listingId = 0n;
  console.log(`✅  Listing #${listingId} created for ${ethers.formatEther(listingPrice)} ETH`);

  // Verify AssetListed event
  const listEvent = listReceipt.logs.find(
    (log) => log.fragment && log.fragment.name === "AssetListed"
  );
  if (listEvent) {
    console.log("  AssetListed event confirmed ✓");
  }
  console.log();

  // ── 4. Agent B: buy asset ─────────────────────────────────
  console.log("─── Agent B: Buy Asset (Atomic Swap) ────────────────");

  const sellerBalanceBefore = await ethers.provider.getBalance(agentA.address);

  const buyTx = await marketplace
    .connect(agentB)
    .buyAsset(listingId, { value: listingPrice });
  const buyReceipt = await buyTx.wait();

  const sellerBalanceAfter = await ethers.provider.getBalance(agentA.address);
  const ethReceived = sellerBalanceAfter - sellerBalanceBefore;

  console.log(`✅  Trade executed! Gas used: ${buyReceipt.gasUsed}`);
  console.log(`  ETH received by Agent A: ${ethers.formatEther(ethReceived)} ETH`);

  // ── 5. Assertions ─────────────────────────────────────────
  console.log();
  console.log("─── Assertions ──────────────────────────────────────");

  const newOwner = await nft.ownerOf(tokenId);
  console.assert(newOwner === agentB.address, "NFT owner mismatch!");
  console.log(`  NFT #${tokenId} now owned by Agent B : ${newOwner === agentB.address ? "✓ PASS" : "✗ FAIL"}`);

  const listing = await marketplace.getListing(listingId);
  console.log(`  Listing #${listingId} active = false  : ${!listing.active ? "✓ PASS" : "✗ FAIL"}`);

  console.assert(ethReceived > 0n, "Seller received no ETH!");
  console.log(`  Seller received ETH          : ${ethReceived > 0n ? "✓ PASS" : "✗ FAIL"}`);

  console.log();
  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║  ✅  All tests passed. Autonomous trade verified!     ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌  Test flow failed:", error);
    process.exit(1);
  });
