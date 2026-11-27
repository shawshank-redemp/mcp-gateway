import type {Request, Response, NextFunction} from "express";
export function timeoutMiddleware(req:Request,res:Response , next:NextFunction){
    res.setTimeout(5000,()=>{
        if(!res.headersSent){
            res.status(504).json({
                error:"gateway timeout"
            });
        }
    });
    next();
}
