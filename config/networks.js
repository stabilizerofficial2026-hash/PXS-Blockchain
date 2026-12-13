module.exports = {
  ethereum: {
    name: "Ethereum",
    chainId: 1,
    rpcUrl: process.env.ETHEREUM_RPC_URL
  },
  ethereumSepolia: {
    name: "Ethereum Sepolia",
    chainId: 11155111,
    rpcUrl: process.env.SEPOLIA_RPC_URL
  },
  bsc: {
    name: "BNB Smart Chain",
    chainId: 56,
    rpcUrl: process.env.BSC_RPC_URL
  },
  bscTestnet: {
    name: "BNB Smart Chain Testnet",
    chainId: 97,
    rpcUrl: process.env.BSC_TESTNET_RPC_URL
  },
  solana: {
    name: "Solana Mainnet",
    cluster: "mainnet-beta"
  },
  solanaDevnet: {
    name: "Solana Devnet",
    cluster: "devnet"
  },
  bitcoin: {
    name: "Bitcoin Mainnet",
    network: "mainnet"
  },
  bitcoinTestnet: {
    name: "Bitcoin Testnet",
    network: "testnet"
  }
};
