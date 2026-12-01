export class KitchenAudio {
  constructor() {
    this.muted=false;
    this.lastTap=0;
  }
  unlock() {
    if(this.muted) return;
    try {
      if(!this.ctx) {
        const Context=window.AudioContext||window.webkitAudioContext;
        this.ctx=new Context();
        const ctx=this.ctx;
        const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
        const noise=buffer.getChannelData(0);
        for(let i=0;i<noise.length;i++) noise[i]=(Math.random()*2-1)*(.55+.45*Math.random());
        const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;
        const filter=ctx.createBiquadFilter();filter.type='bandpass';filter.frequency.value=840;filter.Q.value=.7;
        this.slide=ctx.createGain();this.slide.gain.value=0;
        source.connect(filter).connect(this.slide).connect(ctx.destination);
        source.start();
      }
      this.ctx.resume().catch(()=>{});
    } catch {}
  }
  motion(speed,impact,melt) {
    if(!this.ctx) return;
    const now=this.ctx.currentTime;
    this.slide.gain.setTargetAtTime(this.muted?0:Math.min(.048,speed*.021+melt*.006),now,.09);
    if(!this.muted && impact>.7 && now-this.lastTap>.13) {
      this.lastTap=now;this.note(136,.055,.095,now,'sine');
    }
  }
  note(freq,volume,duration,t,type='triangle') {
    const ctx=this.ctx, oscillator=ctx.createOscillator(), gain=ctx.createGain();
    oscillator.type=type;oscillator.frequency.value=freq;
    gain.gain.setValueAtTime(.001,t);
    gain.gain.exponentialRampToValueAtTime(volume,t+.014);
    gain.gain.exponentialRampToValueAtTime(.001,t+duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(t);oscillator.stop(t+duration+.01);
  }
  finish(last) {
    if(!this.ctx||this.muted) return;
    const notes=last?[523,659,784,1047]:[523,659,784];
    notes.forEach((f,i)=>this.note(f,.045,.31,this.ctx.currentTime+i*.067));
  }
}

