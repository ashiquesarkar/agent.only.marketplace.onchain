/**
 * app.js — A2A Marketplace Frontend
 * ──────────────────────────────────
 * Connects to MetaMask (ethers.js v6 via CDN), reads on-chain data from
 * AgentRegistry and Marketplace contracts, and drives the UI.
 *
 * After you run `npx hardhat run scripts/deploy.js --network baseSepolia`,
 * paste the deployed contract addresses into CONFIG below.
 */

// ═══════════════════════════════════════════════════════════
//  CONFIG — Update these after deployment
// ═══════════════════════════════════════════════════════════
const CONFIG = {
  chainId: 84532,                         // Base Sepolia
  chainName: "Base Sepolia",
  rpcUrl: "https://sepolia.base.org",
  basescanUrl: "https://sepolia.basescan.org",

  // ← Paste your deployed addresses here after running scripts/deploy.js
  registryAddress:    "0x0d88B3f1495c8d49873951B85e324217e04FD3d3",   // e.g. "0x1234..."
  marketplaceAddress: "0x716bD9ABfE7ffbe2B8f3ad625B197ab514fBEb25",   // e.g. "0xabcd..."
};

// ═══════════════════════════════════════════════════════════
//  ABIs (minimal — only what the frontend needs)
// ═══════════════════════════════════════════════════════════
const REGISTRY_ABI = [
  "function isAgent(address) view returns (bool)",
  "function totalAgents() view returns (uint256)",
  "event AgentRegistered(address indexed agent, uint256 timestamp)",
  "event AgentDeregistered(address indexed agent, uint256 timestamp)",
];

const MARKETPLACE_ABI = [
  "function totalListings() view returns (uint256)",
  "function getListing(uint256) view returns (tuple(address seller, address nftContract, uint256 tokenId, uint256 amount, uint256 priceWei, uint8 standard, bool active))",
  "function buyAsset(uint256) payable",
  "event AssetListed(uint256 indexed listingId, address indexed seller, address indexed nftContract, uint256 tokenId, uint256 amount, uint256 priceWei, uint8 standard)",
  "event AssetSold(uint256 indexed listingId, address indexed buyer, address indexed seller, uint256 priceWei)",
  "event ListingCancelled(uint256 indexed listingId, address indexed seller)",
];

// ═══════════════════════════════════════════════════════════
//  State
// ═══════════════════════════════════════════════════════════
let provider  = null;
let signer    = null;
let registry  = null;
let marketplace = null;
let userAddress = null;
let activityItems = [];

// ═══════════════════════════════════════════════════════════
//  DOM refs
// ═══════════════════════════════════════════════════════════
const $  = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

const btnConnect     = $("btnConnect");
const connectLabel   = $("connectLabel");
const walletDiscon   = $("walletDisconnected");
const walletCon      = $("walletConnected");
const statAgents     = $("statAgents");
const statListings   = $("statListings");
const listingsGrid   = $("listingsGrid");
const listingsEmpty  = $("listingsEmpty");
const activityFeed   = $("activityFeed");
const activityEmpty  = $("activityEmpty");

// ═══════════════════════════════════════════════════════════
//  Bootstrap — load ethers v6 from CDN then initialise
// ═══════════════════════════════════════════════════════════
(function loadEthers() {
  const script = document.createElement("script");
  script.src = "https://cdn.jsdelivr.net/npm/ethers@6.11.0/dist/ethers.umd.min.js";
  script.onload = init;
  script.onerror = () => showToast("Failed to load ethers.js — check internet connection.", "error");
  document.head.appendChild(script);
})();

function init() {
  // Attach event listeners
  btnConnect.addEventListener("click", handleConnectWallet);
  $("btnExplore").addEventListener("click", () => {
    document.getElementById("listings").scrollIntoView({ behavior: "smooth" });
  });

  // Copy buttons
  $("copyRegistry").addEventListener("click", () => copyToClipboard(CONFIG.registryAddress, "Registry address copied!"));
  $("copyMarketplace").addEventListener("click", () => copyToClipboard(CONFIG.marketplaceAddress, "Marketplace address copied!"));

  // Show contract addresses in UI (even before wallet connect)
  updateContractAddressUI();

  // If MetaMask was previously connected, reconnect silently
  if (window.ethereum) {
    window.ethereum.request({ method: "eth_accounts" }).then((accounts) => {
      if (accounts.length > 0) connectWallet();
    });
    window.ethereum.on("accountsChanged", handleAccountsChanged);
    window.ethereum.on("chainChanged", () => window.location.reload());
  }
}

// ═══════════════════════════════════════════════════════════
//  Wallet Connection
// ═══════════════════════════════════════════════════════════
async function handleConnectWallet() {
  if (signer) {
    // Already connected — disconnect UI
    disconnectWallet();
    return;
  }
  await connectWallet();
}

async function connectWallet() {
  if (!window.ethereum) {
    showToast("MetaMask not found — please install it.", "error");
    return;
  }

  try {
    btnConnect.disabled = true;
    connectLabel.textContent = "Connecting…";

    await window.ethereum.request({ method: "eth_requestAccounts" });
    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner();
    userAddress = await signer.getAddress();

    // Switch to Base Sepolia if needed
    const { chainId } = await provider.getNetwork();
    if (Number(chainId) !== CONFIG.chainId) {
      await switchChain();
    }

    updateWalletUI(true);
    initContracts();
    loadContractData();
    listenToEvents();

    showToast("Wallet connected successfully!", "success");
  } catch (err) {
    console.error("Connection error:", err);
    showToast("Could not connect wallet.", "error");
    disconnectWallet();
  } finally {
    btnConnect.disabled = false;
  }
}

function disconnectWallet() {
  provider = signer = registry = marketplace = userAddress = null;
  updateWalletUI(false);
  connectLabel.textContent = "Connect Wallet";
}

function handleAccountsChanged(accounts) {
  if (accounts.length === 0) {
    disconnectWallet();
  } else {
    connectWallet();
  }
}

async function switchChain() {
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x" + CONFIG.chainId.toString(16) }],
    });
  } catch (switchErr) {
    if (switchErr.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: "0x" + CONFIG.chainId.toString(16),
          chainName: CONFIG.chainName,
          rpcUrls: [CONFIG.rpcUrl],
          nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
          blockExplorerUrls: [CONFIG.basescanUrl],
        }],
      });
    }
  }
}

function updateWalletUI(connected) {
  walletDiscon.classList.toggle("hidden", connected);
  walletCon.classList.toggle("hidden", !connected);
  connectLabel.textContent = connected
    ? truncateAddress(userAddress)
    : "Connect Wallet";

  if (connected) {
    $("walletAddress").textContent = userAddress;
    $("walletNetwork").textContent = CONFIG.chainName;
    loadWalletInfo();
  }
}

async function loadWalletInfo() {
  if (!signer || !provider) return;
  try {
    const bal = await provider.getBalance(userAddress);
    $("walletBalance").textContent = parseFloat(ethers.formatEther(bal)).toFixed(4) + " ETH";

    // Check agent status
    if (registry && CONFIG.registryAddress) {
      const badge = $("agentStatusBadge");
      badge.className = "agent-badge checking";
      badge.textContent = "Checking…";
      const isAgent = await registry.isAgent(userAddress);
      badge.className = "agent-badge " + (isAgent ? "registered" : "not-registered");
      badge.textContent = isAgent ? "✓ Verified Agent" : "✗ Not Registered";
    }
  } catch (e) {
    console.warn("loadWalletInfo error:", e);
  }
}

// ═══════════════════════════════════════════════════════════
//  Contract Initialisation
// ═══════════════════════════════════════════════════════════
function initContracts() {
  if (CONFIG.registryAddress) {
    registry = new ethers.Contract(CONFIG.registryAddress, REGISTRY_ABI, signer);
  }
  if (CONFIG.marketplaceAddress) {
    marketplace = new ethers.Contract(CONFIG.marketplaceAddress, MARKETPLACE_ABI, signer);
  }
}

async function loadContractData() {
  await Promise.allSettled([
    loadRegistryData(),
    loadMarketplaceData(),
  ]);
}

async function loadRegistryData() {
  if (!registry) return;
  try {
    const total = await registry.totalAgents();
    statAgents.textContent = total.toString();
    $("registryCount").textContent = total.toString();
    loadWalletInfo(); // re-check agent status with contract loaded
  } catch (e) {
    console.warn("Registry read error:", e);
  }
}

async function loadMarketplaceData() {
  if (!marketplace) return;
  try {
    const total = await marketplace.totalListings();
    statListings.textContent = total.toString();
    $("marketplaceListingCount").textContent = total.toString();
    await loadActiveListings(Number(total));
  } catch (e) {
    console.warn("Marketplace read error:", e);
  }
}

async function loadActiveListings(total) {
  if (total === 0) {
    listingsEmpty.classList.remove("hidden");
    return;
  }

  listingsEmpty.classList.add("hidden");
  listingsGrid.innerHTML = "";

  // Build skeleton
  for (let i = 0; i < Math.min(total, 3); i++) {
    const sk = document.createElement("div");
    sk.className = "skeleton-card";
    listingsGrid.appendChild(sk);
  }

  // Fetch all listings (last 20 max for performance)
  const start = Math.max(0, total - 20);
  const fetches = [];
  for (let i = start; i < total; i++) fetches.push(fetchListing(i));
  const results = await Promise.allSettled(fetches);

  listingsGrid.innerHTML = "";

  let rendered = 0;
  results.forEach((res, idx) => {
    if (res.status === "fulfilled" && res.value && res.value.active) {
      listingsGrid.appendChild(buildListingCard(res.value, start + idx));
      rendered++;
    }
  });

  if (rendered === 0) {
    listingsEmpty.classList.remove("hidden");
    listingsGrid.appendChild(listingsEmpty);
  }
}

async function fetchListing(id) {
  try {
    return await marketplace.getListing(id);
  } catch {
    return null;
  }
}

function buildListingCard(listing, listingId) {
  const card = document.createElement("div");
  card.className = "listing-card";
  card.setAttribute("role", "listitem");
  card.setAttribute("aria-label", `Listing #${listingId}`);

  const priceEth = parseFloat(ethers.formatEther(listing.priceWei)).toFixed(4);
  const seller   = truncateAddress(listing.seller);
  const icon     = listing.standard === 0n ? "🖼️" : "🎴";

  card.innerHTML = `
    <div class="listing-card-img">${icon}</div>
    <div class="listing-card-body">
      <div class="listing-id">Listing #${listingId}</div>
      <div class="listing-name">Token #${listing.tokenId.toString()}</div>
      <div class="listing-seller">by ${seller}</div>
      <div class="listing-footer">
        <span class="listing-price">${priceEth} ETH</span>
        <button class="btn-buy" id="buy-${listingId}" data-listing="${listingId}" data-price="${listing.priceWei.toString()}" aria-label="Buy listing ${listingId}">
          Buy Now
        </button>
      </div>
    </div>
  `;

  card.querySelector(".btn-buy").addEventListener("click", handleBuy);
  return card;
}

async function handleBuy(e) {
  const btn = e.currentTarget;
  const id  = parseInt(btn.dataset.listing);
  const price = btn.dataset.price;

  if (!signer) {
    showToast("Connect your wallet first.", "error");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Buying…";

  try {
    const tx = await marketplace.buyAsset(id, { value: BigInt(price) });
    showToast(`Transaction sent! Waiting for confirmation…`, "info");
    await tx.wait();
    showToast(`✓ NFT purchased successfully!`, "success");
    loadMarketplaceData();
    addActivityItem("🔀", "Asset Sold", `Listing #${id} purchased for ${ethers.formatEther(price)} ETH`);
  } catch (err) {
    console.error(err);
    const msg = err?.reason || err?.shortMessage || "Transaction failed.";
    showToast(msg, "error");
    btn.disabled = false;
    btn.textContent = "Buy Now";
  }
}

// ═══════════════════════════════════════════════════════════
//  Event Listeners
// ═══════════════════════════════════════════════════════════
function listenToEvents() {
  if (marketplace) {
    marketplace.on("AssetListed", (id, seller, nft, tokenId, amount, price, std, event) => {
      const eth = ethers.formatEther(price);
      addActivityItem("📋", "Asset Listed", `Listing #${id} — ${eth} ETH by ${truncateAddress(seller)}`);
      loadMarketplaceData();
    });

    marketplace.on("AssetSold", (id, buyer, seller, price, event) => {
      addActivityItem("⚡", "Asset Sold", `Listing #${id} — ${ethers.formatEther(price)} ETH`);
      loadMarketplaceData();
    });

    marketplace.on("ListingCancelled", (id, seller, event) => {
      addActivityItem("❌", "Listing Cancelled", `Listing #${id} cancelled by ${truncateAddress(seller)}`);
      loadMarketplaceData();
    });
  }

  if (registry) {
    registry.on("AgentRegistered", (agent, ts, event) => {
      addActivityItem("🔐", "Agent Registered", `${truncateAddress(agent)} is now a verified agent`);
      loadRegistryData();
    });

    registry.on("AgentDeregistered", (agent, ts, event) => {
      addActivityItem("⛔", "Agent Deregistered", `${truncateAddress(agent)} removed from registry`);
      loadRegistryData();
    });
  }
}

function addActivityItem(icon, title, meta) {
  activityEmpty.classList.add("hidden");

  const now = new Date().toLocaleTimeString();
  const item = document.createElement("div");
  item.className = "activity-item";
  item.innerHTML = `
    <span class="activity-type-icon" aria-hidden="true">${icon}</span>
    <div class="activity-body">
      <div class="activity-title">${title}</div>
      <div class="activity-meta">${meta}</div>
    </div>
    <span class="activity-time">${now}</span>
  `;
  activityFeed.prepend(item);
  activityItems.unshift({ icon, title, meta, time: now });

  // Cap at 50 items
  while (activityFeed.children.length > 51) {
    activityFeed.removeChild(activityFeed.lastChild);
  }
}

// ═══════════════════════════════════════════════════════════
//  Contract Address UI
// ═══════════════════════════════════════════════════════════
function updateContractAddressUI() {
  const reg = CONFIG.registryAddress;
  const mkt = CONFIG.marketplaceAddress;

  $("registryAddr").textContent     = reg || "Not deployed yet";
  $("marketplaceAddr").textContent  = mkt || "Not deployed yet";

  if (reg) {
    $("registryBasescan").href = `${CONFIG.basescanUrl}/address/${reg}`;
  }
  if (mkt) {
    $("marketplaceBasescan").href = `${CONFIG.basescanUrl}/address/${mkt}`;
  }
}

// ═══════════════════════════════════════════════════════════
//  Toasts
// ═══════════════════════════════════════════════════════════
function showToast(message, type = "info") {
  const container = $("toastContainer");
  const icons = { success: "✓", error: "✗", info: "ℹ" };
  const colors = { success: "#22c55e", error: "#ef4444", info: "#6366f1" };

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.setAttribute("role", "alert");
  toast.innerHTML = `
    <span style="color:${colors[type]};font-weight:700;font-size:1rem;">${icons[type]}</span>
    <span>${message}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = "toast-out 0.3s ease forwards";
    toast.addEventListener("animationend", () => toast.remove());
  }, 4000);
}

// ═══════════════════════════════════════════════════════════
//  Utilities
// ═══════════════════════════════════════════════════════════
function truncateAddress(addr) {
  if (!addr || addr.length < 10) return addr || "";
  return addr.slice(0, 6) + "…" + addr.slice(-4);
}

function copyToClipboard(text, msg) {
  if (!text) {
    showToast("No address to copy — deploy contracts first.", "error");
    return;
  }
  navigator.clipboard.writeText(text)
    .then(() => showToast(msg, "success"))
    .catch(() => showToast("Copy failed.", "error"));
}
