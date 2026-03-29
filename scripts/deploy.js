const { ethers, network } = require("hardhat");

/**
 * deploy.js
 * ─────────
 * Deploys the A2A Marketplace system in the correct order:
 *   1. AgentRegistry  (must exist first — Marketplace needs its address)
 *   2. Marketplace    (receives Registry address in constructor)
 *
 * Usage:
 *   Local:       npx hardhat run scripts/deploy.js --network localhost
 *   Base Sepolia: npx hardhat run scripts/deploy.js --network baseSepolia
 */
async function main() {
  const [deployer] = await ethers.getSigners();

  console.log("\n╔══════════════════════════════════════════════════════╗");
  console.log("║         A2A NFT Marketplace — Deployment             ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");
  console.log(`  Network   : ${network.name}`);
  console.log(`  Deployer  : ${deployer.address}`);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`  Balance   : ${ethers.formatEther(balance)} ETH`);
  console.log();

  // ── Step 1: Deploy AgentRegistry ─────────────────────────
  console.log("⏳  [1/2] Deploying AgentRegistry...");
  const AgentRegistry = await ethers.getContractFactory("AgentRegistry");
  const registry = await AgentRegistry.deploy();
  await registry.waitForDeployment();
  const registryAddress = await registry.getAddress();
  console.log(`✅  AgentRegistry deployed at: ${registryAddress}\n`);

  // ── Step 2: Deploy Marketplace ───────────────────────────
  console.log("⏳  [2/2] Deploying Marketplace...");
  const Marketplace = await ethers.getContractFactory("Marketplace");
  const marketplace = await Marketplace.deploy(registryAddress);
  await marketplace.waitForDeployment();
  const marketplaceAddress = await marketplace.getAddress();
  console.log(`✅  Marketplace deployed at: ${marketplaceAddress}\n`);

  // ── Deployment Summary ────────────────────────────────────
  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║                 Deployment Summary                   ║");
  console.log("╠══════════════════════════════════════════════════════╣");
  console.log(`║  AgentRegistry : ${registryAddress}  ║`);
  console.log(`║  Marketplace   : ${marketplaceAddress}  ║`);
  console.log("╚══════════════════════════════════════════════════════╝\n");

  // ── Verification Instructions ─────────────────────────────
  if (network.name === "baseSepolia") {
    console.log("📋  To verify on Basescan, run:\n");
    console.log(`npx hardhat verify --network baseSepolia ${registryAddress} "${deployer.address}"\n`);
    console.log(`npx hardhat verify --network baseSepolia ${marketplaceAddress} "${registryAddress}" "${deployer.address}"\n`);
  }

  // ── Save addresses to file ────────────────────────────────
  const fs = require("fs");
  const addresses = {
    network: network.name,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    contracts: {
      AgentRegistry: registryAddress,
      Marketplace: marketplaceAddress,
    },
  };
  fs.writeFileSync(
    "deployed-addresses.json",
    JSON.stringify(addresses, null, 2)
  );
  console.log("💾  Addresses saved to deployed-addresses.json");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("❌  Deployment failed:", error);
    process.exit(1);
  });
