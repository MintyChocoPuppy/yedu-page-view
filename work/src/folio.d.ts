declare module '*.css' { const style: string; export default style; }
declare const DEMO: boolean;
declare const VERSION:string
declare const chrome:{runtime:{sendMessage:(message:unknown)=>Promise<{ok:boolean;items?:unknown[]}>}}
