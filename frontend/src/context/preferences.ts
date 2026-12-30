/** Local UI preferences. The desktop bridge keeps them stable even if the backend port changes. */
type DesktopPrefs = { readPreference?: (key:string)=>string|null; writePreference?: (key:string,value:string)=>void };
const bridge=()=> (window as unknown as {mx13Desktop?:DesktopPrefs}).mx13Desktop;
export function readPreference(key:string):string|null {
  try { return bridge()?.readPreference?.(key) ?? localStorage.getItem(key); } catch { return localStorage.getItem(key); }
}
export function writePreference(key:string,value:string):void {
  localStorage.setItem(key,value);
  try { bridge()?.writePreference?.(key,value); } catch { /* browser storage remains available */ }
}
