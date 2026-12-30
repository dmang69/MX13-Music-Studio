import { readPreference, writePreference } from '../context/preferences';
import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Download, FileAudio, Film, Image, Mic, Music2, Play, Sparkles, Upload, Wand2 } from 'lucide-react';
import { API_BASE, apiRequest, getAuthToken, resolveMediaUrl } from '../api/client';
import { audioEngine, type MasteringPresetId } from '../audio/engine';
import { useStudio } from '../context/StudioContext';
import { AudioSetup, MicrophoneCheck, getAudioChoice } from '../components/OnboardingWizard';
import type { Track } from '../types';

const artwork=(t:Track)=>resolveMediaUrl(t.cover_url||t.cover_art_url||'/assets/mx13-music-logo.png');
const isSketch=(t:Track)=>t.generation_source==='DEMO_SYNTH_PREVIEW';
const label=(t:Track)=>isSketch(t)?'Preview sketch':t.generation_source==='USER_UPLOAD'?'Your recording':'AI-generated audio';
const duration=(t:Track)=>`${Math.floor(t.duration_sec/60)}:${String(t.duration_sec%60).padStart(2,'0')}`;
function TrackArt({track}:{track:Track}) {return <img src={artwork(track)} alt="" onError={e=>{e.currentTarget.onerror=null;e.currentTarget.src='./assets/mx13-music-logo.png';}}/>;}
async function downloadFile(path:string, filename:string, share=false) {
  const token=getAuthToken();
  const response=await fetch(path.startsWith('/api/')?API_BASE+path:resolveMediaUrl(path),{headers:token?{Authorization:`Bearer ${token}`}:{}});
  if(!response.ok)throw new Error('Could not prepare the file.');
  const blob=await response.blob();
  if(share&&navigator.share&&navigator.canShare?.({files:[new File([blob],filename,{type:blob.type})]})){
    await navigator.share({files:[new File([blob],filename,{type:blob.type})],title:filename});return;
  }
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
}

export function SimpleHome({onCreate,onRecord}:{onCreate:(prompt:string)=>void;onRecord:()=>void}){
  const {tracks,setActiveTrack,setActiveWorkspace}=useStudio();const [prompt,setPrompt]=useState('');
  return <div className="simple-page home-page">
    <div className="home-hero">
      <div className="hero-copy"><h1>Make something<br/>worth listening to.</h1><p>Start with an idea, a recording, or a song of your own.</p>
      <form className="hero-prompt" onSubmit={e=>{e.preventDefault();onCreate(prompt);}}><textarea aria-label="Describe the song you want to create" placeholder="Describe the song you want to create…" value={prompt} onChange={e=>setPrompt(e.target.value)} rows={3}/><button className="primary-cta" type="submit"><Sparkles size={18}/> Create a song</button></form></div>
      <div className="hero-art" aria-hidden="true"><img src="./assets/studio-console.png" alt=""/></div>
    </div>
    <section><h2>Try a starting point</h2><div className="template-grid">
      <button className="template-card" onClick={()=>onCreate('An uplifting pop song with a catchy chorus and warm guitars')}><div className="template-icon pop"><Music2 size={26}/></div><strong>Pop Song</strong><span>Catchy and uplifting</span></button>
      <button className="template-card" onClick={()=>onCreate('A mellow chill beat with soft keys and relaxed drums')}><div className="template-icon chill"><AudioLines size={26}/></div><strong>Chill Beat</strong><span>Relaxed and atmospheric</span></button>
      <button className="template-card" onClick={onRecord}><div className="template-icon record"><Mic size={26}/></div><strong>Record Vocals</strong><span>Capture your own sound</span></button>
    </div></section>
    <section><div className="section-title"><h2>Recent Projects</h2><button className="text-link" onClick={()=>setActiveWorkspace('project-library')}>View all</button></div>
      {tracks.length?<div className="recent-grid">{tracks.slice(0,4).map(t=><button className="recent-card" key={t.id} onClick={()=>{setActiveTrack(t);audioEngine.togglePlay(t);}}><TrackArt track={t}/><div><strong>{t.title}</strong><small>{label(t)} · {duration(t)}</small></div><Play size={18}/></button>)}</div>:<div className="empty-state">Your songs and recordings will appear here when you're ready.</div>}
    </section>
  </div>;
}

export function SimpleCreate({prompt,setPrompt}:{prompt:string;setPrompt:(v:string)=>void}){
  const {notify,refreshAll,setActiveTrack,setActiveWorkspace,backendOnline,proMode,providers}=useStudio();
  const [genre,setGenre]=useState('Pop');const [mood,setMood]=useState('Uplifting');const [instrumental,setInstrumental]=useState(false);
  const [details,setDetails]=useState(false);const [lyrics,setLyrics]=useState('');const [title,setTitle]=useState('');const [voice,setVoice]=useState('auto');
  const [working,setWorking]=useState(false);const [created,setCreated]=useState<Track|null>(null);
  const [tab,setTab]=useState<'lyrics'|'voice'|'art'|'video'>('lyrics');
  const choice=getAudioChoice();const preview=choice==='preview';const instrumentalOnly=preview||choice==='huggingface'||instrumental;
  const create=async()=>{
    if(!prompt.trim()||working)return;setWorking(true);setCreated(null);
    try{
      const result=await apiRequest<{tracks:Track[]}>('/api/v1/studio/generate',{method:'POST',body:JSON.stringify({
        mode:'song_only',title:title.trim()||prompt.trim().slice(0,65),prompt:prompt.trim(),genre,mood,
        lyrics:instrumental?'':lyrics, vocal_style:instrumentalOnly?'instrumental':'studio_clean',vocal_gender:instrumentalOnly?'instrumental':voice,
        duration_sec:preview?12:180,preview_only:preview,require_provider_audio:!preview,provider_id:preview?null:choice,batch_count:1,
      })});
      const t=result.tracks?.[0];if(!t)throw new Error('No saved track was returned.');
      setCreated(t);setActiveTrack(t);audioEngine.loadTrack(t,false);await refreshAll();notify(preview?'Your sketch is ready.':'Your track is ready.','success');
    }catch(error){notify(error instanceof Error?error.message:'Could not create the song. Try again.','error');}finally{setWorking(false);}
  };
  const customizeCover=async(path:string,file?:File)=>{
    if(!created)return;setWorking(true);
    try{
      let cover=path;
      if(file){const form=new FormData();form.append('file',file);const uploaded=await apiRequest('/api/v1/studio/uploads',{method:'POST',body:form});cover=uploaded.upload.download_url;}
      const res=await apiRequest('/api/v1/studio/tracks/'+created.id,{method:'PUT',body:JSON.stringify({cover_art_url:cover})});
      setCreated(res.track);await refreshAll();notify('Cover art saved.','success');
    }catch{notify('Could not save cover art.','error');}finally{setWorking(false);}
  };
  const createVideo=async()=>{
    if(!created)return;setWorking(true);
    try{
      const res=await apiRequest('/api/v1/studio/videos',{method:'POST',body:JSON.stringify({title:created.title+' — Music Video',track_id:created.id,aspect_ratio:'16:9'})});
      const rendered=await apiRequest('/api/v1/studio/videos/'+res.video.id+'/render-mp4',{method:'POST',body:JSON.stringify({aspect_ratio:'16:9'})});
      await downloadFile(rendered.download_url,created.title+'.mp4');notify('Cover-art video exported.','success');await refreshAll();
    }catch{notify('Could not create the video.','error');}finally{setWorking(false);}
  };
  return <div className="simple-page">
    <div className="page-heading"><h1>Create a song</h1><p>Tell us what you want to hear.</p></div>
    <div className="create-layout">
      <form className="simple-panel composer" onSubmit={e=>{e.preventDefault();void create();}}>
        <label>Song description<textarea className="simple-input" autoFocus rows={5} placeholder="A bright pop song about starting over, with warm guitars…" value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
        <fieldset><legend>Genre</legend><div className="chips">{['Pop','Hip-hop','Rock','Electronic','Country','R&B','Jazz','Other'].map(g=><button type="button" key={g} className={`chip ${genre===g?'chosen':''}`} aria-pressed={genre===g} onClick={()=>setGenre(g)}>{g}</button>)}</div></fieldset>
        <fieldset><legend>Mood</legend><div className="chips">{['Uplifting','Chill','Emotional','Energetic','Dark','Romantic'].map(m=><button type="button" key={m} className={`chip ${mood===m?'chosen':''}`} aria-pressed={mood===m} onClick={()=>setMood(m)}>{m}</button>)}</div></fieldset>
        <label className="toggle-label"><input type="checkbox" checked={instrumentalOnly} disabled={preview||choice==='huggingface'} onChange={e=>setInstrumental(e.target.checked)}/> Instrumental only</label>
        <div className="quality-note"><span>{preview?'Preview Mode · 12-second instrumental sketch':choice==='huggingface'?'Hugging Face · music generation':'Connected music service'}</span><button type="button" className="text-link" onClick={()=>setActiveWorkspace('settings')}>{preview?'Upgrade Audio Quality':'Change service'}</button></div>
        <button className="primary-cta large-cta" disabled={!prompt.trim()||working||!backendOnline} type="submit"><Sparkles size={20}/>{working?'Creating your track…':preview?'Create Song Sketch':'Create Song'}</button>
        <button type="button" className="text-link" aria-expanded={details} onClick={()=>setDetails(v=>!v)}>{details?'Hide details':'Customize Details'}</button>
        {details&&<div className="customize"><label>Song title (optional)<input className="simple-input" value={title} maxLength={200} placeholder="Untitled song" onChange={e=>setTitle(e.target.value)}/></label>
          <div className="chips">{([{id:'lyrics',name:'Lyrics'},{id:'voice',name:'Vocals'},{id:'art',name:'Cover Art'},{id:'video',name:'Music Video'}] as const).map(x=><button type="button" key={x.id} className={`chip ${tab===x.id?'chosen':''}`} onClick={()=>setTab(x.id)}>{x.name}</button>)}</div>
          {tab==='lyrics'&&<label>Lyrics<textarea className="simple-input" rows={5} value={lyrics} onChange={e=>setLyrics(e.target.value)} placeholder="Write or paste your lyrics."/><small className="muted">{preview||choice==='huggingface'?'Your lyrics will be saved, but this mode does not sing them.':'Vocal generation depends on your connected music service.'}</small></label>}
          {tab==='voice'&&<label>Voice style<select className="simple-input" disabled={instrumentalOnly} value={voice} onChange={e=>setVoice(e.target.value)}><option value="auto">Let the service choose</option><option value="female">Female voice</option><option value="male">Male voice</option></select><small className="muted">{preview||choice==='huggingface'?'Connect a singing-capable licensed service to request vocals.':'Vocal availability varies by service.'}</small></label>}
          {tab==='art'&&<div>{created?<div className="cover-pick">{['mx13-music-logo','album-glass-cedar','album-midnight-frequency','album-rabbit-holes','album-sub-bass-meridian'].map(a=><button type="button" key={a} aria-label={`Choose ${a.replaceAll('-',' ')}`} disabled={working} onClick={()=>void customizeCover('/assets/'+a+'.png')}><img src={'./assets/'+a+'.png'} alt=""/></button>)}<label className="secondary-button">Upload image<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={working} onChange={e=>{if(e.target.files?.[0])void customizeCover('',e.target.files[0]);}}/></label></div>:<p className="muted">Create your song first, then select or upload its cover.</p>}{proMode&&<button type="button" className="text-link" onClick={()=>setActiveWorkspace('artwork-studio')}>Open Artwork Studio</button>}</div>}
          {tab==='video'&&<div className="connection-form"><p className="muted">Make a playable MP4 with your song and cover art. This is a cover-art video, not AI-generated scenes.</p><button type="button" className="secondary-button" disabled={!created||working} onClick={()=>void createVideo()}><Film size={16}/> Export music video</button>{proMode&&<button type="button" className="text-link" onClick={()=>setActiveWorkspace('video-studio')}>Open Music Video Studio</button>}</div>}
        </div>}
      </form>
      <aside className="simple-panel create-result">
        <div className="result-art">{created?<TrackArt track={created}/>:<img src="./assets/album-midnight-frequency.png" alt=""/>}</div>
        {created?<><h2>{created.title}</h2><p className="muted">{label(created)} · {duration(created)}</p><button className="primary-cta" onClick={()=>audioEngine.togglePlay(created)}><Play size={18}/> Play</button><button className="secondary-button" onClick={()=>setActiveWorkspace('project-library')}>Open My Music</button></>:<><h2>Your next song</h2><p className="muted">Your new track will appear here when it's ready.</p></>}
      </aside>
    </div>
  </div>;
}

const PRESETS: {name:string;id:MasteringPresetId}[]=[{name:'Warm',id:'streaming_warm'},{name:'Bright',id:'cinema_wide'},{name:'Punchy',id:'club_punch'},{name:'Clean Vocal',id:'acoustic_raw'}];
export function SimpleStudio({startingAction}:{startingAction:'record'|'import'|'none'}){
  const {activeTrack,setActiveTrack,refreshAll,notify,proMode,setProMode,setActiveWorkspace,backendOnline}=useStudio();
  const [recording,setRecording]=useState(false);const [busy,setBusy]=useState(false);const [level,setLevel]=useState(0);
  const [preset,setPreset]=useState<MasteringPresetId>('streaming_warm');
  const fileRef=useRef<HTMLInputElement>(null);const [showFull,setShowFull]=useState(false);
  const [recordingBlob,setRecordingBlob]=useState<{url:string;blob:Blob}|null>(null);
  useEffect(()=>{if(!recording)return;const timer=window.setInterval(()=>setLevel(audioEngine.getMicLevel()*100),100);return()=>clearInterval(timer);},[recording]);
  useEffect(()=>()=>{void audioEngine.stopMicRecording().then(r=>URL.revokeObjectURL(r.url)).catch(()=>{});},[]);
  const importFile=async(file:File)=>{
    setBusy(true);try{const form=new FormData();form.append('file',file);const res=await apiRequest<{track:Track}>('/api/v1/studio/tracks/import',{method:'POST',body:form});setActiveTrack(res.track);audioEngine.loadTrack(res.track,false);await refreshAll();notify('Audio saved to My Music.','success');return true;}
    catch(e){notify(e instanceof Error?e.message:'Import failed. Try another audio file.','error');return false;}finally{setBusy(false);}
  };
  const record=async()=>{if(recording){try{const r=await audioEngine.stopMicRecording();setRecording(false);setLevel(0);setRecordingBlob(r);}catch{notify('Could not finish recording.','error');}return;}
    try{audioEngine.pause();await audioEngine.startMicRecording(readPreference('mx13_mic_device')||undefined);setRecording(true);}catch{notify('Microphone access is unavailable. Check your device permissions.','error');}};
  const saveRecording=async()=>{if(!recordingBlob)return;const ext=recordingBlob.blob.type.includes('mp4')?'m4a':recordingBlob.blob.type.includes('ogg')?'ogg':'webm';if(await importFile(new File([recordingBlob.blob],`Recording-${new Date().toISOString().replace(/[:.]/g,'-')}.${ext}`,{type:recordingBlob.blob.type}))){URL.revokeObjectURL(recordingBlob.url);setRecordingBlob(null);}};
  const master=async()=>{if(!activeTrack)return;setBusy(true);try{const res=await apiRequest('/api/v1/studio/tracks/'+activeTrack.id+'/render-master',{method:'POST',body:JSON.stringify({format:'wav',preset})});await downloadFile(res.master.download_url,`${activeTrack.title}-${preset}.wav`);notify('Polished WAV exported.','success');}catch{notify('Could not polish this audio file.','error');}finally{setBusy(false);}};
  return <div className="simple-page"><div className="page-heading"><h1>Studio</h1><p>Record, import, and polish your sound.</p></div>
    <div className="studio-action-grid">
      <div className={`simple-panel action-panel ${startingAction==='record'?'highlight-panel':''}`}><div className="template-icon record"><Mic size={26}/></div><h2>Record Mic</h2><p className="muted">Record your voice or instrument and save it to your library.</p>
        <button className="primary-cta" disabled={busy} onClick={()=>void record()}>{recording?'Stop recording':'Start recording'}</button>{recording&&<div role="meter" aria-label="Recording level" aria-valuenow={Math.round(level)} aria-valuemin={0} aria-valuemax={100} className="level-meter"><div style={{width:`${level}%`}}/></div>}
        {recordingBlob&&<><audio controls src={recordingBlob.url}/><button disabled={busy||!backendOnline} className="secondary-button" onClick={()=>void saveRecording()}>Save recording</button><button className="text-link" onClick={()=>{URL.revokeObjectURL(recordingBlob.url);setRecordingBlob(null);}}>Discard recording</button></>}
      </div>
      <div className={`simple-panel action-panel drop-zone ${startingAction==='import'?'highlight-panel':''}`} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(backendOnline&&!busy&&e.dataTransfer.files[0])void importFile(e.dataTransfer.files[0]);}}>
        <div className="template-icon chill"><FileAudio size={26}/></div><h2>Drop Audio File</h2><p className="muted">Drag a recording here, or choose a file from your device (up to 50 MB and 10 minutes).</p><input ref={fileRef} type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.webm,.aiff" hidden onChange={e=>{if(e.target.files?.[0])void importFile(e.target.files[0]);e.target.value='';}}/>
        <button className="secondary-button" disabled={busy||!backendOnline} onClick={()=>fileRef.current?.click()}><Upload size={18}/> Choose audio</button>
      </div>
    </div>
    <div className="simple-panel composer"><h2>Polish your sound</h2>
      {activeTrack?<div className="current-track"><TrackArt track={activeTrack}/><strong>{activeTrack.title}</strong><button className="secondary-button" onClick={()=>audioEngine.togglePlay(activeTrack)}><Play size={16}/> Play</button></div>:<p className="muted">Choose a song in My Music or add audio above.</p>}
      <div className="chips">{PRESETS.map(p=><button className={`chip ${preset===p.id?'chosen':''}`} key={p.id} aria-pressed={preset===p.id} onClick={()=>{setPreset(p.id);audioEngine.applyMasteringPreset(p.id);}}>{p.name}</button>)}</div>
      <button className="primary-cta" disabled={!activeTrack||busy||!backendOnline} onClick={()=>void master()}><Download size={18}/> Export polished WAV</button>
    </div>
    <div className="simple-panel full-studio"><div><h2>Full studio</h2><p className="muted">Multitrack editing and detailed mixing when you need them.</p></div><button className="secondary-button" onClick={()=>{if(proMode)setActiveWorkspace('daw');else setShowFull(v=>!v);}}>Open Full Studio</button></div>
    {showFull&&!proMode&&<div className="simple-panel"><p>Full Studio is part of the optional Pro &amp; Label Tools. Turn it on to see the advanced workspaces.</p><button className="primary-cta" onClick={()=>setActiveWorkspace('settings')}>Open Settings</button></div>}
  </div>;
}

export function SimpleLibrary(){
  const {tracks,refreshAll,setActiveTrack,setActiveWorkspace,notify,backendOnline}=useStudio();
  const [search,setSearch]=useState('');const [busy,setBusy]=useState('');const [rename,setRename]=useState<string|null>(null);const [name,setName]=useState('');const [rights,setRights]=useState<string|null>(null);
  const [cover,setCover]=useState<string|null>(null);
  const uploadCover=async(t:Track,file:File)=>{setBusy(t.id);try{const form=new FormData();form.append('file',file);const res=await apiRequest('/api/v1/studio/uploads',{method:'POST',body:form});await update(t,{cover_art_url:res.upload.download_url});}catch{notify('Could not upload cover art.','error');}finally{setBusy('');}};
  const shown=tracks.filter(t=>t.title.toLowerCase().includes(search.toLowerCase()));
  const update=async(t:Track,fields:Record<string,string>)=>{setBusy(t.id);try{const res=await apiRequest('/api/v1/studio/tracks/'+t.id,{method:'PUT',body:JSON.stringify(fields)});if(audioEngine.getState().track?.id===t.id)audioEngine.loadTrack(res.track);await refreshAll();setRename(null);setCover(null);notify('Song updated.','success');}catch{notify('Could not save the change.','error');}finally{setBusy('');}};
  const exportTrack=async(t:Track,format:'wav'|'mp3'|'video'|'share')=>{setBusy(t.id);try{
    if(format==='video'){const res=await apiRequest('/api/v1/studio/videos',{method:'POST',body:JSON.stringify({title:t.title+' — Music Video',track_id:t.id,aspect_ratio:'16:9'})});const video=await apiRequest('/api/v1/studio/videos/'+res.video.id+'/render-mp4',{method:'POST',body:JSON.stringify({aspect_ratio:'16:9'})});await downloadFile(video.download_url,t.title+'.mp4');}
    else if(format==='wav'||format==='mp3'){const res=await apiRequest('/api/v1/studio/tracks/'+t.id+'/render-master',{method:'POST',body:JSON.stringify({format,preset:'acoustic_raw'})});await downloadFile(res.master.download_url,t.title+'.'+format);}
    else {const res=await apiRequest('/api/v1/studio/tracks/'+t.id+'/render-master',{method:'POST',body:JSON.stringify({format:'wav',preset:'acoustic_raw'})});await downloadFile(res.master.download_url,t.title+'.wav',true);}
    notify(format==='share'?'File ready to share.':'Export ready.','success');
  }catch(e){if((e as Error)?.name!=='AbortError')notify('Export could not be completed. Check audio availability and try again.','error');}finally{setBusy('');}};
  return <div className="simple-page"><div className="section-title page-heading"><div><h1>My Music</h1><p>All your songs and recordings in one place.</p></div><button className="primary-cta" onClick={()=>setActiveWorkspace('music-generator')}>＋ New Song</button></div>
    <input className="simple-input library-search" aria-label="Search your music" placeholder="Search your music…" value={search} onChange={e=>setSearch(e.target.value)}/>
    {shown.length===0&&<div className="empty-state">No songs found. Create or import a track to get started.</div>}
    <div className="library-grid">{shown.map(t=><article key={t.id} className="simple-panel library-card"><TrackArt track={t}/><div className="library-card-body">
      {rename===t.id?<form onSubmit={e=>{e.preventDefault();if(name.trim())void update(t,{title:name.trim()});}}><input aria-label="Song name" className="simple-input" autoFocus maxLength={200} value={name} onChange={e=>setName(e.target.value)}/><button className="secondary-button" disabled={!!busy}>Save name</button><button className="text-link" type="button" onClick={()=>setRename(null)}>Cancel</button></form>:<h2>{t.title}</h2>}
      <p className="muted">{label(t)} · {duration(t)}</p>
      <div className="card-actions"><button className="primary-cta" onClick={()=>{setActiveTrack(t);audioEngine.togglePlay(t);}}><Play size={16}/> Play</button><button className="secondary-button" onClick={()=>{setActiveTrack(t);audioEngine.loadTrack(t,false);setActiveWorkspace('simple-studio');}}>Edit</button><button className="text-link" onClick={()=>{setRename(t.id);setName(t.title);}}>Rename</button></div>
      <div className="card-actions"><label className="muted">Export <select aria-label={`Export ${t.title}`} className="simple-input" disabled={!!busy||!backendOnline} value="" onChange={e=>{if(e.target.value)void exportTrack(t,e.target.value as 'wav'|'mp3'|'video');}}><option value="">Choose format</option><option value="wav">WAV</option><option value="mp3">MP3</option><option value="video">Video (cover art)</option></select></label><button className="secondary-button" disabled={!!busy||!backendOnline} onClick={()=>void exportTrack(t,'share')}>Share</button></div>
      {busy===t.id&&<p role="status" className="muted">Preparing file…</p>}
      <button className="text-link" onClick={()=>setCover(cover===t.id?null:t.id)}><Image size={16}/> Cover art</button>
      {cover===t.id&&<div className="cover-pick">{['mx13-music-logo','album-glass-cedar','album-midnight-frequency','album-rabbit-holes','album-sub-bass-meridian'].map(a=><button key={a} aria-label={`Choose ${a.replaceAll('-',' ')}`} disabled={!!busy} onClick={()=>void update(t,{cover_art_url:'/assets/'+a+'.png'})}><img src={'./assets/'+a+'.png'} alt=""/></button>)}<label className="secondary-button" style={{cursor:"pointer"}}>Upload image<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={!!busy} onChange={e=>{if(e.target.files?.[0])void uploadCover(t,e.target.files[0]);}}/></label></div>}
      <button className="text-link" aria-expanded={rights===t.id} onClick={()=>setRights(rights===t.id?null:t.id)}>Rights &amp; Ownership Details</button>
      {rights===t.id&&<div className="rights-details"><p>{label(t)}. {isSketch(t)?'This is a short local instrumental sketch, not a full AI song.':t.generation_source==='USER_UPLOAD'?'You are responsible for the rights to your recording.':'Check your provider’s license before distributing.'}</p>{t.isrc&&<p>ISRC: {t.isrc}</p>}<p>{t.commercial_rights_note}</p></div>}
    </div></article>)}</div>
  </div>;
}

export function SimpleSettings({onSetup}:{onSetup:()=>void}){
  const {theme,setTheme,proMode,setProMode,setActiveWorkspace,highContrast,setHighContrast,reducedMotion,setReducedMotion,user,switchRole}=useStudio();
  return <div className="simple-page settings-page"><div className="page-heading"><h1>Settings</h1><p>Make MX13 work the way you like.</p></div>
    <section className="simple-panel composer"><h2>AI music service</h2><AudioSetup/></section>
    <section className="simple-panel composer"><h2>Audio devices</h2><MicrophoneCheck/></section>
    <section className="simple-panel composer"><h2>Appearance</h2><div className="chips"><button className={`chip ${theme==='dark'?'chosen':''}`} onClick={()=>setTheme('dark')}>Dark</button><button className={`chip ${theme==='light'?'chosen':''}`} onClick={()=>setTheme('light')}>Light</button></div><label className="toggle-label"><input type="checkbox" checked={highContrast} onChange={e=>setHighContrast(e.target.checked)}/> Higher contrast</label><label className="toggle-label"><input type="checkbox" checked={reducedMotion} onChange={e=>setReducedMotion(e.target.checked)}/> Reduce motion</label></section>
    <section className="simple-panel composer"><h2>Pro &amp; Label Tools</h2><p className="muted">Show the full studio, distribution, rights, models, and business workspaces. This changes the interface, not your account permissions.</p><label className="toggle-label"><input role="switch" type="checkbox" checked={proMode} onChange={e=>setProMode(e.target.checked)}/> Enable Pro &amp; Label Tools</label>{proMode&&<><label>Workspace view<select className="simple-input" value={user?.workspace_mode||'studio'} onChange={e=>void switchRole(e.target.value as 'creator'|'studio'|'label'|'admin')}><option value="creator">Creator</option><option value="studio">Studio</option><option value="label">Label</option>{user?.role==='admin'&&<option value="admin">Administration</option>}</select></label><button className="secondary-button" onClick={()=>setActiveWorkspace('advanced-settings')}>Open advanced settings</button></>}</section>
    <section className="simple-panel composer"><h2>Getting started</h2><button className="secondary-button" onClick={onSetup}>Run first-time setup again</button></section>
  </div>;
}
