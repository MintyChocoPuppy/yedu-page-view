declare module '*.css' { const style: string; export default style; }
declare const DEMO: boolean;
declare const SAFARI: boolean;
declare const USERSCRIPT: boolean;
declare const VERSION:string
declare const BLOSSOM:{readonly viewBox:string;readonly d:string;readonly fill:string}
declare const chrome:{runtime:{
  sendMessage:(message:unknown)=>Promise<{ok:boolean;items?:unknown[];[name:string]:any}>
  onMessage?:{
    addListener:(fn:RuntimeReceiver)=>void
    removeListener:(fn:RuntimeReceiver)=>void
  }
  id?:string
}}
type RuntimeReceiver=(message:any,sender:{id?:string},respond:(result:any)=>void)=>boolean|undefined|void
