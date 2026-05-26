const express = require("express");
const morgan = require("morgan");
const cors = require("cors");
const path = require("path");
const killPort = require("kill-port");

const { callRpc } = require("./config/getContract");

require("dotenv").config();

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3001;

const checkPort = async (port, maxPort = 65535) => {
  if (port > maxPort) {
    throw new Error("No available ports found");
  }

  try {
    const isPortAlreadyFree = (err) =>
      typeof err?.message === "string" &&
      /no process running on port/i.test(err.message);

    try {
      await killPort(port, "tcp");
    } catch (err) {
      if (!isPortAlreadyFree(err)) {
        return checkPort(port + 1, maxPort);
      }
    }

    try {
      await killPort(port, "udp");
    } catch (err) {
      if (!isPortAlreadyFree(err)) {
        return checkPort(port + 1, maxPort);
      }
    }

    return port;
  } catch (err) {
    return checkPort(port + 1, maxPort);
  }
};

(async () => {
  const safePort = await checkPort(PORT);
  const getPort = (await import("get-port")).default; // dynamic import
  const final_port = await getPort({ port: safePort });

  console.log(`Port ${final_port} is free. Ready to start server.`);

  // Middleware
  app.use(cors({ origin: `http://localhost:${final_port}` }));
  app.use(express.json());
  app.use(morgan("dev"));

  // Routes
  app.use("/api/items", require("./routes/items"));
  app.use("/api/stats", require("./routes/stats"));

  /**
   * @route    GET /api/ShouryaApiTest
   * @desc     Fetch basic public chain data via JSON-RPC (block number, chainId, and an address balance). Tries multiple supported chains and returns the first successful result.
   * @author   Shourya
   * @access   public
   * @param    {Request}  req  - Express request object (no params required)
   * @param    {Response} res  - Express response object
   * @returns  {JSON} { chain, rpcMethods, addressQueried, blockNumberHex, blockNumber, chainIdHex, chainId, balanceHex, balanceWei, fetchedAt }
   * @throws   502 if all configured public RPC endpoints fail
   *
   * @example
   * curl http://localhost:3001/api/ShouryaApiTest
   */
  // GET /api/ShouryaApiTest
  app.get("/api/ShouryaApiTest", async (req, res) => {
    const chainsToTry = [
      "polygon",
      "bsc",
      "arbitrum",
      "avalanche",
      "optimism",
      "xdai",
      "fantom",
      "ethereum",
    ];
    const address = "0x00000000219ab540356cBB839Cbe05303d7705Fa";

    const errors = [];

    for (const chain of chainsToTry) {
      try {
        const [blockNumberHex, chainIdHex, balanceHex] = await Promise.all([
          callRpc(chain, "eth_blockNumber"),
          callRpc(chain, "eth_chainId"),
          callRpc(chain, "eth_getBalance", [address, "latest"]),
        ]);

        const result = {
          chain,
          rpcMethods: ["eth_blockNumber", "eth_chainId", "eth_getBalance"],
          addressQueried: address,
          blockNumberHex,
          blockNumber: parseInt(blockNumberHex, 16),
          chainIdHex,
          chainId: parseInt(chainIdHex, 16),
          balanceHex,
          balanceWei: BigInt(balanceHex).toString(),
          fetchedAt: new Date().toISOString(),
        };

        console.log("[ShouryaApiTest] result:", result);
        return res.json(result);
      } catch (err) {
        errors.push({ chain, message: err?.message || String(err) });
      }
    }

    console.error("[ShouryaApiTest] error: all RPCs failed", errors);
    return res.status(502).json({
      error: "Failed to fetch on-chain data from all supported RPCs",
      triedChains: chainsToTry,
      errors,
    });
  });

  require("./config/dbHandler.js").connect();

  // Serve static files in production
  if (process.env.NODE_ENV === "production") {
    app.use(express.static("client/build"));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve(__dirname, "client", "build", "index.html"));
    });
  }

  // Start server
  app.listen(final_port, () => {
    console.log(`Backend running on http://localhost:${final_port}`);
  });
})();
