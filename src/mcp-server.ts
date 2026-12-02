
import express from "express";
import type { Request, Response } from "express";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import * as z from "zod/v4";

// ------------------------------------
// 1. Configuration
// ------------------------------------

const PORT = 4001;

const MODE = process.env.MODE ?? "ok";

// ------------------------------------
// 2. In-memory note storage
// ------------------------------------

const notes: { id: number; text: string }[] = [];

let nextNoteId = 1;

// ------------------------------------
// 3. Utility function
// ------------------------------------

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ------------------------------------
// 4. Create an MCP server
// ------------------------------------

function createMcpServer(): McpServer {

    const server = new McpServer({
        name: "demo-server",
        version: "1.0.0"
    });

    // --------------------------------
    // Tool 1: get_weather
    // --------------------------------

    server.registerTool(
        "get_weather",
        {
            description: "Get fake weather information for a city",
            inputSchema: {
                city: z.string()
            }
        },
        async ({ city }) => {

            return {
                content: [
                    {
                        type: "text",
                        text: `${city}: 27°C, cloudy`
                    }
                ]
            };

        }
    );

    // --------------------------------
    // Tool 2: create_note
    // --------------------------------

    server.registerTool(
        "create_note",
        {
            description: "Create and save a note",
            inputSchema: {
                text: z.string()
            }
        },
        async ({ text }) => {

            const note = {
                id: nextNoteId++,
                text
            };

            notes.push(note);

            return {
                content: [
                    {
                        type: "text",
                        text: `Note created successfully. ID: ${note.id}`
                    }
                ]
            };

        }
    );

    return server;
}

// ------------------------------------
// 5. Express application
// ------------------------------------

const app = express();

app.use(express.json());

// ------------------------------------
// 6. MCP endpoint
// ------------------------------------

app.post("/mcp", async (req: Request, res: Response) => {

    console.log("MCP request received:", req.body);

    try {

        // MODE: error
        // Simulate an upstream HTTP 500 failure

        if (MODE === "error") {
            console.log("MODE=error: returning HTTP 500");

            return res.status(500).end();
        }

        // MODE: slow
        // Simulate a slow upstream server

        if (MODE === "slow") {
            console.log("MODE=slow: delaying response by 10 seconds");

            await sleep(10_000);

            // The gateway might have already cancelled
            // its outgoing request during this delay.

            if (res.destroyed) {
                console.log("Client disconnected before response");
                return;
            }
        }

        // Create a fresh MCP server for this request

        const server = createMcpServer();

        // Create a fresh stateless transport

        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
             enableJsonResponse: true
        });

        // Clean up after the HTTP response closes

        res.on("close", () => {
            void transport.close();
            void server.close();
        });

        // Connect the MCP server to the transport

        await server.connect(transport);

        // Let the SDK handle the incoming MCP request

        await transport.handleRequest(req, res, req.body);

    } catch (error) {

        console.error("MCP server error:", error);

        if (!res.headersSent && !res.destroyed) {
            res.status(500).json({
                error: "Internal MCP server error"
            });
        }

    }

});

// ------------------------------------
// 7. Start server
// ------------------------------------

app.listen(PORT, () => {
    console.log(`MCP server running at http://localhost:${PORT}/mcp`);
    console.log(`Current MODE: ${MODE}`);
});

