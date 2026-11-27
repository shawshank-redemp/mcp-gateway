import express from "express";
import {rateLimiter} from  "./middleware/ratelimiter";
const app = express();
const PORT = 3000;

app.get("/health", rateLimiter , (req,res)=>{
    res.json({
        status:"ok"
    });
});

app.listen(PORT,()=>{
    console.log(`server running on port ${PORT}`);
});