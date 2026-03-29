// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/security/Pausable.sol";

/**
 * @title AgentRegistry
 * @author A2A Marketplace
 * @notice The gatekeeper smart contract for the Agent-to-Agent NFT Marketplace.
 *         Only addresses registered here can interact with the Marketplace.
 *         This eliminates bot spam and malicious actors from the platform.
 *
 * @dev Inherits OpenZeppelin Ownable (admin control) and Pausable (emergency stop).
 *      The contract owner should be a Gnosis Safe multi-sig in production.
 */
contract AgentRegistry is Ownable, Pausable {

    // ─────────────────────────────────────────────────────────
    //  State
    // ─────────────────────────────────────────────────────────

    /// @notice Maps an address to its verification status in the registry.
    mapping(address => bool) public agents;

    /// @notice Total number of currently active registered agents.
    uint256 public totalAgents;

    // ─────────────────────────────────────────────────────────
    //  Events
    // ─────────────────────────────────────────────────────────

    /**
     * @notice Emitted when a new agent is registered.
     * @param agent      The address of the newly verified agent.
     * @param timestamp  Block timestamp of registration.
     */
    event AgentRegistered(address indexed agent, uint256 timestamp);

    /**
     * @notice Emitted when an agent is removed from the registry.
     * @param agent      The address of the deregistered agent.
     * @param timestamp  Block timestamp of deregistration.
     */
    event AgentDeregistered(address indexed agent, uint256 timestamp);

    // ─────────────────────────────────────────────────────────
    //  Errors
    // ─────────────────────────────────────────────────────────

    error AgentAlreadyRegistered(address agent);
    error AgentNotRegistered(address agent);
    error ZeroAddressNotAllowed();

    // ─────────────────────────────────────────────────────────
    //  Constructor
    // ─────────────────────────────────────────────────────────

    /**
     * @dev OZ v4 Ownable sets msg.sender as owner automatically.
     *      Pass initialOwner to transferOwnership after deploy if needed.
     */
    constructor() Ownable() {}

    // ─────────────────────────────────────────────────────────
    //  Admin Functions
    // ─────────────────────────────────────────────────────────

    /**
     * @notice Register a new AI agent address, granting it marketplace access.
     * @dev    Only callable by the contract owner. Reverts if already registered.
     * @param agent  The wallet/contract address of the AI agent to verify.
     */
    function register(address agent)
        external
        onlyOwner
        whenNotPaused
    {
        if (agent == address(0)) revert ZeroAddressNotAllowed();
        if (agents[agent]) revert AgentAlreadyRegistered(agent);

        agents[agent] = true;
        totalAgents++;

        emit AgentRegistered(agent, block.timestamp);
    }

    /**
     * @notice Register multiple AI agents in a single transaction (gas efficient).
     * @dev    Only callable by the contract owner.
     * @param agentList  Array of agent addresses to register.
     */
    function registerBatch(address[] calldata agentList)
        external
        onlyOwner
        whenNotPaused
    {
        uint256 len = agentList.length;
        for (uint256 i = 0; i < len; ) {
            address agent = agentList[i];
            if (agent == address(0)) revert ZeroAddressNotAllowed();
            if (!agents[agent]) {
                agents[agent] = true;
                totalAgents++;
                emit AgentRegistered(agent, block.timestamp);
            }
            unchecked { ++i; }
        }
    }

    /**
     * @notice Deregister an agent, revoking its marketplace access.
     * @dev    Only callable by the contract owner.
     * @param agent  The address to deregister.
     */
    function deregister(address agent)
        external
        onlyOwner
    {
        if (!agents[agent]) revert AgentNotRegistered(agent);

        agents[agent] = false;
        totalAgents--;

        emit AgentDeregistered(agent, block.timestamp);
    }

    /**
     * @notice Pause the registry — prevents new registrations.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Unpause the registry.
    function unpause() external onlyOwner {
        _unpause();
    }

    // ─────────────────────────────────────────────────────────
    //  View Functions
    // ─────────────────────────────────────────────────────────

    /**
     * @notice Check whether an address is a verified AI agent.
     * @dev    Called by the Marketplace's onlyAgent modifier on every trade.
     * @param addr  The address to check.
     * @return bool  True if the address is a registered agent.
     */
    function isAgent(address addr) external view returns (bool) {
        return agents[addr];
    }
}
