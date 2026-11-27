
import express from "express";

const app = express();

app.use(express.json());
app.post("/mcp", async (req, res) => {
    console.log("Upstream received request");

    await new Promise(resolve => setTimeout(resolve, 6000));

    res.json({
        success: true,
        message: "Slow upstream response"
    });
});

app.listen(4001, () => {
    console.log("Mock upstream running on port 4001");
});


