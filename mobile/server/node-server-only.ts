// The dedicated Node server is the only consumer of the website's server-only modules.
if (typeof window !== "undefined") throw new Error("This module is server-only.");
