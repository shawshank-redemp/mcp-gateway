type RetryOptions={
    maxRetries :number;
    initialDelay :number;
}
export async function retry<T>(
    operation :() =>Promise<T>,
    options : RetryOptions
):Promise<T>{
    const {maxRetries, initialDelay} = options;
    let attempt =0;
    while(true){
        try{
        return await operation();
    }catch(error){
        if(attempt >= maxRetries){
            throw error;
        }
        const exponentialDelay = initialDelay * Math.pow(2,attempt);
        const jitter = Math.random()*100;
        const delay = exponentialDelay+jitter;
        await new Promise(resolve=>setTimeout(resolve,delay));
        attempt++;
    }
}
}