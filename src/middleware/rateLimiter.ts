import type {Request,Response,NextFunction} from "express";

const buckets = new Map<string,{
    tokens:number,
    lastRefillTime:number;
}>();

export function rateLimiter(
    req : Request,
    res : Response,
    next : NextFunction // used in express middleware , to pass control to the next middleware
){
   const clientid = (req.headers["x-client-id"] as string) || req.ip || "unknown"; //treat this value as string, if id exist use it , else if ip exist use it 
   // if both exist take first one id if none exist use unknown ths us logical or 
    let bucket = buckets.get(clientid); //get the token and time of this id if he is old user 
    const now = Date.now();
    if(!bucket){
        bucket={
            tokens:5,
            lastRefillTime : Date.now(),
        };
        buckets.set(clientid,bucket);
    }
    //if user already exists then calcuate new tokens based on present time 
    const elapsedseconds = (now - bucket.lastRefillTime)/1000; //total seconds happened
    const newTokens = Math.min(5,bucket.tokens+elapsedseconds*1); // caluctate newtokens in his bucket
    bucket.tokens = newTokens; //for updation
    bucket.lastRefillTime = now;

  
    if(bucket.tokens<1){
        return res.status(429).json({
            error:"Too many requests"
        });
    }
    bucket.tokens-=1;
    next();
}
export function resetBuckets() {
    buckets.clear();
}