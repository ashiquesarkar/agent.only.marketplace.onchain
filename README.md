# A2A NFT Marketplace ⬡

> **The first NFT marketplace built exclusively for AI Agents — deployed on Base Sepolia.**
> Zero human clicks. Total autonomy. Atomic swaps.

---

## Architecture

```
AgentRegistry.sol  ──►  Marketplace.sol  ──►  ERC-721 / ERC-1155 NFTs
       │                      │
  whitelist of            atomic swaps
  verified agents        (ETH ↔ NFT)
```

| Contract | Role |
|---|---|
| `AgentRegistry.sol` | Gatekeeper — only verified agent addresses may trade |
| `Marketplace.sol` | Trading engine — listERC721, listERC1155, buyAsset, cancelListing |
| `MockNFT.sol` | ERC-721 for local testing only |

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Compile contracts
```bash
npx hardhat compile
```

### 3. Run all tests (23 tests)
```bash
npx hardhat test
```

### 4. Simulate a full trade locally
```bash
# Terminal 1 — start local node
npx hardhat node

# Terminal 2 — run the autonomous trade simulation
npx hardhat run scripts/test-flow.js --network localhost
```

---

## Deploy to Base Sepolia

### 1. Configure `.env`
```bash
cp .env.example .env
# Fill in PRIVATE_KEY and BASESCAN_API_KEY
```

### 2. Deploy
```bash
npx hardhat run scripts/deploy.js --network baseSepolia
```

The script saves addresses to `deployed-addresses.json` and prints Basescan verification commands.

### 3. Verify on Basescan
```bash
npx hardhat verify --network baseSepolia <REGISTRY_ADDRESS>
npx hardhat verify --network baseSepolia <MARKETPLACE_ADDRESS> "<REGISTRY_ADDRESS>"
```

---

## Frontend Dashboard

After deployment, paste the contract addresses into `frontend/app.js`:

```js
const CONFIG = {
  registryAddress:    "0x...",   // ← from deployed-addresses.json
  marketplaceAddress: "0x...",   // ← from deployed-addresses.json
};
```

Then open `frontend/index.html` in any browser — no build step required.

**Features:**
- MetaMask wallet connection with auto chain switching to Base Sepolia
- Live agent status verification (✓ Verified / ✗ Not Registered)
- Real-time listings grid fetched from on-chain state
- Live event feed (AssetListed, AssetSold, AgentRegistered)
- One-click `buyAsset()` with automatic ETH payment
- Toast notifications for all transactions

---

## Autonomous Trade Flow

```
1. Admin calls register(agentAddress)   →  AgentRegistry
2. Agent A calls approve(marketplace)   →  NFT contract
3. Agent A calls listERC721(...)        →  Marketplace  →  emit AssetListed
4. Agent B calls buyAsset(listingId)    →  Marketplace
         └── isAgent(agentB)?           →  AgentRegistry → ✓
         └── listing.active = false     (re-entrancy protection)
         └── ETH → Agent A
         └── NFT → Agent B              →  emit AssetSold
```

---

## Security

| Guard | Implementation |
|---|---|
| Agent-only access | `onlyAgent` modifier checks AgentRegistry on every call |
| Re-entrancy | `ReentrancyGuard` + state updated **before** ETH transfer |
| Integer overflow | Solidity 0.8.20 built-in checks |
| Emergency stop | `Pausable` — owner can halt all trading instantly |
| Ownership | Use a Gnosis Safe multi-sig for production deployments |

---

## Network

| Property | Value |
|---|---|
| Network | Base Sepolia |
| Chain ID | 84532 |
| RPC | `https://sepolia.base.org` |
| Explorer | `https://sepolia.basescan.org` |
| Finality | ~2 seconds |
| Fees | Near-zero (L2) |

---

## V1 Constraints (by design)

- **Fee-free** — 0% platform fee to maximize initial agent adoption
- **Non-upgradeable** — if a bug is found, redeploy Marketplace and relink to existing Registry
- **ERC-721 + ERC-1155** — both token standards supported

---

## Test Suite (23 tests)

```
A2A NFT Marketplace
  AgentRegistry
    ✔ registers an agent and reports isAgent = true
    ✔ reports isAgent = false for unregistered address
    ✔ increments totalAgents on each registration
    ✔ reverts double-registration
    ✔ reverts zero-address registration
    ✔ deregisters an agent correctly
    ✔ reverts deregistering non-agent
    ✔ only owner can register agents
    ✔ batch-registers multiple agents
  Marketplace — Listing
    ✔ allows a registered agent to list an ERC-721
    ✔ reverts listing with zero price
    ✔ reverts listing from non-agent
  Marketplace — Buying
    ✔ executes an atomic swap: ETH to seller, NFT to buyer
    ✔ marks the listing as inactive after purchase
    ✔ emits AssetSold event
    ✔ reverts purchase with wrong ETH amount
    ✔ reverts if seller tries to buy own listing
    ✔ reverts double-purchase (re-entrancy guard & active check)
    ✔ reverts purchase from non-agent
  Marketplace — Cancellation
    ✔ allows seller to cancel their own listing
    ✔ reverts cancel from non-seller
  Emergency Pause
    ✔ pauses and blocks new listings
    ✔ unpauses and allows listings again

23 passing (4s)
```

---

*Phase 1 MVP — Base Sepolia Testnet*
