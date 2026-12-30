import { readPreference, writePreference } from '../context/preferences';
import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Cloud, Mic, Music, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

export type StartingPoint = 'create' | 'record' | 'import';
export type AudioChoice = 'preview' | 'huggingface' | 'licensed_music_api';
export const getAudioChoice = (): AudioChoice => {
  const saved = readPreference('mx13_audio_choice');
  return saved === 'huggingface' || saved === 'licensed_music_api' ? saved : 'preview';
};
export const saveAudioChoice = (choice: AudioChoice) => writePreference('mx13_audio_choice', choice);

export function AudioSetup({ onReady }: { onReady?: () => void }) {
  const { providers, backendOnline, refreshAll } = useStudio();
  const [choice, setChoice] = useState<AudioChoice>(getAudioChoice);
  const [key, setKey] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState('');
  const [success, setSuccess] = useState(false);
  const selected = providers.find(p => p.id === choice);
  const select = (next: AudioChoice) => {
    setChoice(next); setKey(''); setEndpoint(''); setStatus(''); setSuccess(false);
    if (next === 'preview') { saveAudioChoice(next); onReady?.(); }
  };
  const connect = async () => {
    setTesting(true); setStatus(''); setSuccess(false);
    try {
      if (endpoint && choice === 'licensed_music_api' && !/^https:\/\//i.test(endpoint)) {
        setStatus('Enter an HTTPS address provided by your music service.'); return;
      }
      await apiRequest(`/api/v1/ai/providers/${choice}/config`, {
        method:'POST', body: JSON.stringify({ enabled:true, ...(key.trim()?{api_key:key.trim()}:{}),
          ...(choice==='licensed_music_api' && endpoint.trim()?{base_url:endpoint.trim()}:{}),
        }),
      });
      const result = await apiRequest(`/api/v1/ai/providers/${choice}/test`, { method:'POST' });
      if (!result.authenticated) { setStatus('Connection could not be confirmed. Check your key and try again.'); return; }
      saveAudioChoice(choice);
      setKey(''); setSuccess(true); setStatus('Account connected. Creating a song will check audio availability.');
      await refreshAll(); onReady?.();
    } catch { setStatus('Could not connect. Check your internet connection and service details.'); }
    finally { setTesting(false); }
  };
  return <div className="setup-options">
    <button className={`choice-card ${choice==='preview'?'chosen':''}`} onClick={()=>select('preview')}>
      <Sparkles size={23}/><span><strong>Start Free Right Now</strong><small>Make a short instrumental sketch on your device. No account needed.</small></span>
    </button>
    <button className={`choice-card ${choice!=='preview'?'chosen':''}`} onClick={()=>select('huggingface')}>
      <Cloud size={23}/><span><strong>Connect a Cloud AI Service</strong><small>Create through your own music service account. Provider costs and limits may apply.</small></span>
    </button>
    {choice!=='preview'&&<div className="connection-form">
      <label>Music service<select className="simple-input" value={choice} onChange={e=>select(e.target.value as AudioChoice)}>
        <option value="huggingface">Hugging Face</option><option value="licensed_music_api">My licensed music service</option>
      </select></label>
      {choice==='licensed_music_api'&&<label>Service address<input className="simple-input" type="url" placeholder="https://…" value={endpoint} onChange={e=>setEndpoint(e.target.value)}/></label>}
      <label>Access key<input className="simple-input" type="password" autoComplete="off" placeholder={selected?.configured?'Enter a new key, or use saved key':'Paste your key'} value={key} onChange={e=>setKey(e.target.value)}/></label>
      {choice==='huggingface'?<a className="text-link" href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">Get a Hugging Face access token</a>:<p className="muted">Get the address and key from your licensed service.</p>}
      <button className="secondary-button" disabled={testing||!backendOnline||(!key.trim()&&!selected?.configured)|| (choice==='licensed_music_api'&&!endpoint&&!selected?.base_url)} onClick={()=>void connect()}>{testing?'Checking…':'Test Connection'}</button>
      {status&&<p role="status" className={success?'success-text':'muted'}>{status}</p>}
    </div>}
  </div>;
}

export function MicrophoneCheck() {
  const [devices,setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device,setDevice] = useState(readPreference('mx13_mic_device')||'');
  const [level,setLevel] = useState(0);
  const [testing,setTesting]=useState(false);
  const [error,setError] = useState('');
  const resource=useRef<{stream:MediaStream;ctx:AudioContext;frame:number}|null>(null);
  const stop=()=>{const r=resource.current;if(r){cancelAnimationFrame(r.frame);r.stream.getTracks().forEach(t=>t.stop());void r.ctx.close();resource.current=null;}setTesting(false);setLevel(0);};
  useEffect(()=>{void navigator.mediaDevices?.enumerateDevices().then(list=>setDevices(list.filter(d=>d.kind==='audioinput'))).catch(()=>{});return ()=>{const r=resource.current;if(r){cancelAnimationFrame(r.frame);r.stream.getTracks().forEach(t=>t.stop());void r.ctx.close();resource.current=null;}};},[]);
  const check=async()=>{
    if(testing){stop();return;}setError('');
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:device?{deviceId:{exact:device}}:true});
      const ctx=new AudioContext();const analyser=ctx.createAnalyser();ctx.createMediaStreamSource(stream).connect(analyser);
      const data=new Uint8Array(analyser.fftSize);
      const r={stream,ctx,frame:0};resource.current=r;
      const tick=()=>{if(resource.current!==r)return;analyser.getByteTimeDomainData(data);setLevel(Math.min(100,Math.max(...data.map(v=>Math.abs(v-128)))*100/128));r.frame=requestAnimationFrame(tick);};
      setTesting(true);tick();
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'));
    } catch {setError('Microphone access is unavailable. You can continue and set it up later.');}
  };
  return <div className="mic-check">
    <label>Microphone<select className="simple-input" value={device} onChange={e=>{stop();setDevice(e.target.value);writePreference('mx13_mic_device',e.target.value);}}>
      <option value="">System default</option>{devices.filter(d=>d.deviceId).map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||`Microphone ${i+1}`}</option>)}
    </select></label>
    <button className="secondary-button" onClick={()=>void check()}>{testing?'Stop test':'Test microphone'}</button>
    <div role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level)} className="level-meter"><div style={{width:`${level}%`}}/></div>
    {error&&<p role="status" className="muted">{error}</p>}
  </div>;
}

export function OnboardingWizard({onFinish}: {onFinish:(start?:StartingPoint)=>void}) {
  const [step,setStep]=useState(1);
  const [start,setStart]=useState<StartingPoint>('create');
  const [audioReady,setAudioReady]=useState(getAudioChoice()==='preview');
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{dialog.current?.focus();},[step]);
  const next=()=>{if(step===1)setStep(2);else if(step===2&&start==='record')setStep(3);else onFinish(start);};
  return <div className="wizard-overlay" onKeyDown={e=>{if(e.key==='Escape')onFinish();if(e.key==='Tab'){const nodes=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]');if(nodes?.length){const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}}>
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="wizard-title" className="wizard-card">
      <div className="wizard-top"><span className="muted">Step {step} of 3</span><button className="icon-button" aria-label="Skip setup" onClick={()=>onFinish()}><X size={20}/></button></div>
      <div className="wizard-progress" aria-hidden="true">{[1,2,3].map(n=><span key={n} className={n<=step?'filled':''}/>)}</div>
      {step===1&&<><h1 id="wizard-title">Welcome to MX13</h1><p className="muted">What do you want to do first?</p>
        <div className="setup-options">
          {([{id:'create',title:'Create a Song with AI',icon:Music},{id:'record',title:'Record My Own Voice / Instrument',icon:Mic},{id:'import',title:'Mix or Edit an Existing Track',icon:AudioLines}] as const).map(({id,title,icon:Icon})=><button key={id} className={`choice-card ${start===id?'chosen':''}`} aria-pressed={start===id} onClick={()=>setStart(id)}><Icon size={23}/><strong>{title}</strong></button>)}
        </div></>}
      {step===2&&<><h1 id="wizard-title">Ready-to-play audio</h1><p className="muted">Choose how to make your first track. You can change this later.</p><AudioSetup onReady={()=>setAudioReady(true)}/></>}
      {step===3&&<><h1 id="wizard-title">Quick audio check</h1><p className="muted">Try your microphone or skip and start recording whenever you like.</p><MicrophoneCheck/></>}
      <div className="wizard-bottom">{step>1?<button className="secondary-button" onClick={()=>setStep(s=>s-1)}>Back</button>:<button className="text-link" onClick={()=>onFinish()}>Skip setup</button>}
        <button className="primary-cta" onClick={next}>{step===3||(step===2&&start!=='record')?'Start creating':'Continue'}</button>
      </div>
      {step===2&&!audioReady&&<p className="muted">You can continue with the free sketch mode and connect a service later.</p>}
    </div>
  </div>;
}
