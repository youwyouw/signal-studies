/* screen.js
   One printer for every picture. The plate comes from body.js, or from the drop of liquid metal below,
   and goes through the same steps: echo layers, focus, characters, grain, torn scan lines. */
(function () {
  const TAU = Math.PI * 2, HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;\nconst float PI=3.14159265359,TAU=6.28318530718;\n';
  // restrained dark-field scientific tints for Positive mode (Negative stays pure silver-gelatin monochrome)
  const TINT = [
    [.86, 1.04, 1.14], // 0 Aurelia: cool glacial cyan-silver
    [1.14, .95, .84],  // 1 Corona: warm abyssal amber-sepia
    [.93, 1.02, 1.08], // 2 Specimen: clinical silver-slate microscopy
    [.80, 1.03, 1.18], // 3 Alarm: bioluminescent deep cobalt-cyan
    [1.15, .92, .88],  // 4 Chrysaora: restrained copper-rose
    [.87, 1.10, .98],  // 5 Phyllorhiza: marine celadon-jade
  ];
  function tintAt(out, a, b, m) {
    const A = TINT[a] || TINT[0], B = TINT[b] || A, t = Math.max(0, Math.min(1, m || 0));
    out[0] = A[0] + (B[0] - A[0]) * t;
    out[1] = A[1] + (B[1] - A[1]) * t;
    out[2] = A[2] + (B[2] - A[2]) * t;
    return out;
  }
  const SPEC_BANDS = [[30, 140], [140, 600], [600, 2800], [2800, 10000]];
  const SPEC_KEYS = ['sub', 'low', 'mid', 'air'];
  function spectrum() {
    const S = { sub: 0, low: 0, mid: 0, air: 0 };
    let buf = null;
    S.reset = () => { S.sub = S.low = S.mid = S.air = 0; return S; };
    S.decay = dt => {
      const k = Math.exp(-Math.max(0, dt || 0) / .18);
      for (let i = 0; i < 4; i++) { const key = SPEC_KEYS[i]; S[key] *= k; if (S[key] < 1e-4) S[key] = 0; }
      return S;
    };
    S.step = (bins, sr, fftSize, dt) => {
      if (!bins || !bins.length || !sr || !fftSize) return S.decay(dt);
      const len = bins.length, hz = sr / fftSize, d = Math.max(0, dt || 0);
      for (let b = 0; b < 4; b++) {
        const f0 = SPEC_BANDS[b][0], f1 = SPEC_BANDS[b][1], key = SPEC_KEYS[b];
        const i0 = Math.max(1, Math.min(len - 1, Math.floor(f0 / hz)));
        const i1 = Math.max(i0, Math.min(len - 1, Math.ceil(f1 / hz)));
        let sum2 = 0;
        for (let i = i0; i <= i1; i++) { const v = bins[i] / 255; sum2 += v * v; }
        const raw = Math.sqrt(sum2 / (i1 - i0 + 1));
        const tau = raw > S[key] ? .045 : .18;
        S[key] += (raw - S[key]) * (1 - Math.exp(-d / tau));
        if (S[key] < 1e-4) S[key] = 0;
      }
      return S;
    };
    S.sample = (analyser, sr, dt) => {
      if (!analyser || !sr) return S.decay(dt);
      const n = analyser.frequencyBinCount || (analyser.fftSize >> 1);
      if (!n) return S.decay(dt);
      if (!buf || buf.length !== n) buf = new Uint8Array(n);
      analyser.getByteFrequencyData(buf);
      return S.step(buf, sr, analyser.fftSize || n * 2, dt);
    };
    return S;
  }
  const QUAD = HEAD + 'out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0,1);}';
  const NOISE = `
  float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
  float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  // Perlin gradient noise in three dimensions; the third one is time
  vec3 g3(vec3 p){vec3 q=fract(p*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return normalize(fract((q.xxy+q.yxx)*q.zyx)*2.-1.+1e-4);}
  float perlin(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
    #define D(o) dot(g3(i+o),f-o)
    return mix(mix(mix(D(vec3(0,0,0)),D(vec3(1,0,0)),u.x),mix(D(vec3(0,1,0)),D(vec3(1,1,0)),u.x),u.y),mix(mix(D(vec3(0,0,1)),D(vec3(1,0,1)),u.x),mix(D(vec3(0,1,1)),D(vec3(1,1,1)),u.x),u.y),u.z);}`;
  const BIC = `
  vec4 bic(sampler2D s,vec2 uv){vec2 z=vec2(textureSize(s,0)),p=uv*z-.5,i=floor(p),f=p-i,f2=f*f,f3=f2*f;
    vec2 w0=(1.-3.*f+3.*f2-f3)/6.,w1=(4.-6.*f2+3.*f3)/6.,w2=(1.+3.*f+3.*f2-3.*f3)/6.,w3=f3/6.,a=w0+w1,b=w2+w3,x=(i-.5+w1/a)/z,y=(i+1.5+w3/b)/z;
    return (texture(s,x)*a.x+texture(s,vec2(y.x,x.y))*b.x)*a.y+(texture(s,vec2(x.x,y.y))*a.x+texture(s,y)*b.x)*b.y;}`;

  /* ---- the drop of metal ----
     particles become a smooth surface, its thickness is solved like a soap film under pressure, ripples run over it,
     and it shows nothing but the lamps it reflects */
  const SPLAT_V = HEAD + `layout(location=0)in vec4 a;uniform vec2 uHalf;uniform float uR,uPx;flat out vec4 k;
  void main(){k=vec4(1.,a.zw,0.);gl_Position=vec4(a.xy/uHalf,0,1);gl_PointSize=max(2.*uR*uPx,1.);}`;
  const SPLAT_F = HEAD + `flat in vec4 k;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float d=1.-dot(q,q);if(d<=0.)discard;o=k*d*d*d;}`;
  const MASK = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uS;uniform float uNorm,uIso;void main(){vec4 s=texture(uS,v);float w=s.r/uNorm+s.a;o=vec4(smoothstep(uIso-.07,uIso+.07,w),0,0,1);}`;
  const HALF = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uS;void main(){vec2 d=.5/vec2(textureSize(uS,0));o=.25*(texture(uS,v+d)+texture(uS,v-d)+texture(uS,v+vec2(d.x,-d.y))+texture(uS,v+vec2(-d.x,d.y)));}`;
  /* 1b thickness: laplacian(h) = -1 inside the outline, 0 on it */
  const FILM = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uS,uM;uniform float uDx;void main(){vec2 d=1./vec2(textureSize(uM,0));float m=texture(uM,v).r;float s=texture(uS,v+vec2(d.x,0)).r+texture(uS,v-vec2(d.x,0)).r+texture(uS,v+vec2(0,d.y)).r+texture(uS,v-vec2(0,d.y)).r;o=vec4(m*(s*.25+uDx*uDx*.25),0,0,1);}`;
  /* 2 ripples. r = height, g = speed. Drops are (x, y, radius, push) in body units */
  const WAVE = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uS,uM;uniform vec2 uHalf;uniform float uC,uDamp;uniform vec4 uDrop[24];uniform int uDrops;uniform float uRing[4];
  void main(){vec2 d=1./vec2(textureSize(uS,0));vec2 c=texture(uS,v).rg;float m=texture(uM,v).r;
    float L=0.;for(int i=0;i<4;i++){vec2 e=i==0?vec2(d.x,0):i==1?vec2(-d.x,0):i==2?vec2(0,d.y):vec2(0,-d.y);L+=(texture(uS,v+e).r-c.r)*texture(uM,v+e).r;}
    float s=c.g+L*uC;s*=uDamp;vec2 p=(v*2.-1.)*uHalf;for(int i=0;i<uDrops;i++){vec4 q=uDrop[i];vec2 e=(p-q.xy)/q.z;s+=q.w*exp(-dot(e,e));}
    float x=(length(p-vec2(uRing[0],uRing[1]))-uRing[2])/.10;s+=uRing[3]*exp(-x*x);
    o=vec4((c.r+s)*mix(.6,.9985,m),s*m,0,1);}`;

  /* 3 light */
  const RELIEF = `
  // what lies under the skin: the large forms of each jellyfish, as a mould
  float hump(float x,float w){float t=x/w;return abs(t)<3.5?exp(-t*t):0.;}
  float shoe(vec2 p){float r=length(p),a=atan(p.y,-p.x);return hump(r-.115,.048)*smoothstep(2.9,1.9,abs(a));}
  float relief(vec2 q,int k){
    float u=length(q),a=atan(q.y,q.x),lip=.35*hump(u-.93,.045);
    if(k==0){float t=mod(a+PI/4.,PI/2.)-PI/4.;vec2 p=vec2(cos(t),sin(t))*u-vec2(.265,0);return 1.0*shoe(p)+.30*pow(.5+.5*cos(a*8.),6.)*smoothstep(.36,.60,u)*smoothstep(1.,.85,u)+lip;}
    if(k==1){float s=mod(a,TAU/16.)-TAU/32.;float lobe=hump(u-.44,.085)*pow(cos(s*8.),1.3);float b=mod(a,TAU/19.)-TAU/38.;return .95*lobe+.55*hump(u-.70,.040)*hump(b*u,.030)-.40*hump(u-.80,.020)+.55*hump(u-.90,.050)*(.5+.5*cos(a*38.))+.5*hump(u,.16);}
    if(k==2){float t=mod(a+PI/4.,PI/2.)-PI/4.;vec2 p=(vec2(cos(t),sin(t))*u-vec2(.27,0))/vec2(.075,.125);float x=mod(a,PI/2.)-PI/4.;return .95*exp(-pow(dot(p,p),1.6))+.55*hump(x*u,.022)*smoothstep(.02,.07,u)*smoothstep(.29,.22,u)+.24*pow(.5+.5*cos(a*8.),10.)*smoothstep(.34,.5,u)+lip;}
    if(k==3){float b=mod(a,TAU/19.)-TAU/38.;return .9*hump(u-.52,.026)*smoothstep(.150,.120,abs(b))+.75*hump(u-.80,.13)*pow(.5+.5*cos(a*38.),3.)-.35*hump(u-.64,.02);}
    if(k==4){return .85*pow(.5+.5*cos(a*16.),2.2)*smoothstep(.05,.24,u)*smoothstep(.74,.60,u)+.7*hump(u-.86+.055*abs(cos(a*16.)),.032)+.5*hump(u-.055,.03);}
    float s=0.;for(int i=0;i<58;i++){float fi=float(i),r=.10+.82*sqrt((fi+.5)/58.),w=mix(.026,.044,r)*(.7+.6*fract(fi*.618));if(abs(u-r)>w*3.1)continue;float t=fi*2.39996;vec2 e=q-vec2(cos(t),sin(t))*r;float x2=dot(e,e)/(w*w);if(x2<9.)s+=exp(-x2);}
    return .95*s-.35*hump(u-.735,.02);
  }
  vec2 relief5Grad(vec2 q){
    float u=length(q);vec2 g=vec2(0.);
    for(int i=0;i<58;i++){
      float fi=float(i),r=.10+.82*sqrt((fi+.5)/58.),w=mix(.026,.044,r)*(.7+.6*fract(fi*.618));
      if(abs(u-r)>w*3.1)continue;
      float t=fi*2.39996;vec2 e=q-vec2(cos(t),sin(t))*r;
      float invW2=1./(w*w),x2=dot(e,e)*invW2;
      if(x2<9.)g+=(-2.*invW2*exp(-x2))*e;
    }
    g*=.95;
    float du=(u-.735)/.02;
    if(abs(du)<3.5)g+=(.70*(du/.02)*exp(-du*du))*(q/max(u,1e-4));
    return g;
  }`;
  const LIGHT = HEAD + NOISE + BIC + RELIEF + `
  in vec2 v;out vec4 o;
  uniform sampler2D uMap,uFilm,uWave,uLamp;uniform vec2 uHalf,uRes,uHumSpec;uniform float uNorm,uIso,uT,uDome,uRel,uRip,uTubes,uTubeW,uSoft,uPanel,uAmb,uRot,uHum,uSwell,uRim,uRimW,uTube0;uniform int uKind;
  vec2 restFast(vec2 p){vec4 s=texture(uMap,p);return s.gb/max(s.r,1e-3);}
  /* the room above the liquid, addressed by the slope of the surface */
  float room(vec2 q){
    float r=length(q),a=atan(q.y,q.x)-uRot,L=uAmb*(.05+.30*exp(-r*r*1.1));
    float n=max(uTubes,1.),i=floor(a/TAU*n+.5),e=a-i*TAU/n,d=abs(sin(e))*r+step(1.57,abs(e))*9.,w=uTubeW*(.65+.55*r),aa=fwidth(d)*1.2+.002;
    float lit=texture(uLamp,vec2((mod(i,n)+.5)/64.,.25)).r;
    L+=smoothstep(w+aa,w-aa,d)*smoothstep(uTube0,uTube0+.04,r)*smoothstep(1.55,1.25,r)*lit*step(.5,uTubes);
    float cR=cos(uRot),sR=sin(uRot);vec2 s=mat2(cR,sR,-sR,cR)*q;float ab=fwidth(s.x)+fwidth(s.y)+.004;
    vec2 b=abs(s-vec2(.46,.10))-vec2(.17,.62);L+=uSoft*smoothstep(ab,-ab,max(b.x,b.y));
    vec2 g=s*7.;vec2 c=floor(g),f=fract(g)-.5;float on=texture(uLamp,vec2((mod(c.x+c.y*7.+70.,64.)+.5)/64.,.75)).r,rad=.34*on;float ad=fwidth(g.x)+fwidth(g.y)+.01;
    L+=uPanel*smoothstep(rad+ad,rad-ad,length(f))*step(length(c+.5),9.5)*step(.02,on);
    // a strip along the horizon draws the edge of the drop
    L+=uRim*smoothstep(1.62,1.72,r)*smoothstep(1.95+uRimW,1.80+uRimW,r);
    return L;
  }
  void main(){
    vec2 p=(v*2.-1.)*uHalf;vec4 mp=bic(uMap,v);float w=mp.r/uNorm+mp.a,aw=max(fwidth(w)*.75,1e-4),A=smoothstep(uIso-aw,uIso+aw,w);
    if(A<.002){o=vec4(0);return;}
    float own=clamp(mp.r/uNorm/max(w,1e-3),0.,1.);vec2 U=mp.gb/max(mp.r,1e-3);float u=length(U);
    vec2 e=vec2(.0065,0)/uHalf*.5;vec2 ex=vec2(e.x,0.),ey=vec2(0.,.0065/uHalf.y*.5);float ds=.0065;
    float h=texture(uFilm,v).r;vec2 gh=vec2(bic(uFilm,v+ex*2.).r-bic(uFilm,v-ex*2.).r,bic(uFilm,v+ey*2.).r-bic(uFilm,v-ey*2.).r)/(2.*ds);
    float D=sqrt(max(4.*h,1e-5));vec2 gD=2.*gh/max(D,.02);
    vec2 gw=vec2(bic(uWave,v+ex).r-bic(uWave,v-ex).r,bic(uWave,v+ey).r-bic(uWave,v-ey).r)/ds;
    vec2 gr=vec2(0.);float amp=uRel*own*smoothstep(.0,.45,D);
    if(amp>.001){
      vec2 rx1=restFast(v+ex),rx0=restFast(v-ex),ry1=restFast(v+ey),ry0=restFast(v-ey);
      if(uKind==5){vec2 g5=relief5Grad(U);gr=vec2(dot(g5,rx1-rx0),dot(g5,ry1-ry0))/ds;}
      else{gr=vec2(relief(rx1,uKind)-relief(rx0,uKind),relief(ry1,uKind)-relief(ry0,uKind))/ds;}
    }
    // slow swell (Perlin) and the standing wave of the mains hum
    vec2 gs=vec2(0.);if(uSwell>.001){float n0=perlin(vec3(p*1.5,uT*.16)),n1=perlin(vec3((p+vec2(.03,0))*1.5,uT*.16)),n2=perlin(vec3((p+vec2(0,.03))*1.5,uT*.16));gs=vec2(n1-n0,n2-n0)/.03*uSwell;}
    vec2 gc=vec2(0.);if(uHum>.001){float a=atan(U.y,U.x),hm=clamp(uHumSpec.x,0.,1.),k=34.+hm*14.,ph=uHumSpec.y;float J=cos(k*u-1.2-ph)/sqrt(1.+k*u*.35),dJ=-sin(k*u-1.2-ph)*k/sqrt(1.+k*u*.35);float c=1.+.45*(1.-.45*hm)*cos(8.*a)+.32*hm*cos(16.*a),s=-.45*(1.-.45*hm)*8.*sin(8.*a)-.32*hm*16.*sin(16.*a);vec2 R=U/max(u,1e-3),Tn=vec2(-R.y,R.x);gc=(R*dJ*c+Tn*J*s/max(u,.05))*uHum*own*smoothstep(1.,.85,u);}
    vec2 q=-(gD*uDome+gr*amp*.052+gw*uRip+gs+gc);
    float L=room(q)+.10*exp(-pow((D-.16)/.10,2.));
    o=vec4(L*A,A,D*A,1.);
  }`;

  /* 4 paper. Same recipe as VJ-001: characters sit on a fixed grid, grain is new 24 times a second */
  const PRINT = HEAD + NOISE + `
  in vec2 v;out vec4 o;uniform sampler2D uL,uType;uniform sampler2DArray uEcho;uniform vec2 uRes;uniform float uNeg,uGrain,uAscii,uBlur,uFrame,uT,uCellW,uDark,uDots,uBig;uniform vec3 uTint;uniform vec4 uLay[4];
  // another picture: x radius of the ring (below 0: none), y how much of the old one is left, z how soft it has become, w the ring itself
  uniform sampler2D uOld;uniform vec4 uTurn;uniform vec2 uHalf;uniform float uOldLay;
  vec2 lum(vec2 p){return textureLod(uL,p,0.).rg;}
  vec2 soft(vec2 p,float r){vec2 s=vec2(0.);vec2 a=vec2(r)/uRes;for(int i=0;i<16;i++){float fi=float(i),t=fi*2.39996,k=sqrt((fi+.5)/16.);s+=textureLod(uL,p+vec2(cos(t),sin(t))*k*a,0.).rg;}return s*.0625;}
  float echoSum(vec2 p){
    float g=0.;
    for(int i=0;i<4;i++){vec4 q=uLay[i];if(q.w<.004)continue;vec2 z=(p-.5)/q.y+.5;vec2 e=texture(uEcho,vec3(z,q.x)).rg;g+=e.r*q.w+e.g*q.w*.05;}
    return g;
  }
  vec2 sampleMain(vec2 p,float lod,bool useSoft){
    vec2 pn=p,old=vec2(0.);float in1=1.,crest=0.;
    if(uTurn.x>=0.){
      // the ring bends what lies on both sides of it, as a wave does: the old picture is pushed ahead, the new one is drawn along
      vec2 q=(p*2.-1.)*uHalf;float r=length(q),e=r-uTurn.x,k=exp(-abs(e)*6.5)*min(uTurn.x*2.5,1.);vec2 d=q/max(r,1e-3)/uHalf*.5;in1=smoothstep(.030,-.030,e);
      vec2 po=p-d*k*.20;po=(po-.5)/(1.+.14*uTurn.z)+.5;pn=p+d*k*.075;
      old=mix(useSoft?textureLod(uOld,po,0.).rg:textureLod(uOld,po,lod).rg,texture(uEcho,vec3(po,uOldLay)).rg,uTurn.z)*uTurn.y;crest=uTurn.w*exp(-e*e/.00042);
    }
    vec2 m=useSoft?(uBlur>.6?soft(pn,uBlur):lum(pn)):textureLod(uL,pn,lod).rg;
    return max(mix(old,m,in1),vec2(crest));
  }
  void main(){
    vec2 P=gl_FragCoord.xy;float cw=uCellW,ch=cw*1.5;vec2 id=floor(P/vec2(cw,ch)),c0=(id+.5)*vec2(cw,ch);
    float n=h21(id+3.7);
    // where the characters are allowed to show: patches of Perlin noise that jump, not slide
    float zone=smoothstep(.02,.16,perlin(vec3(id*vec2(.045,.068),floor(uT*1.5)*.37)));
    float big=uBig*smoothstep(.12,.24,perlin(vec3(floor(id/6.)*.31,floor(uT*3.)*.71)));
    if(big>.005){float sc=1.+2.*big;cw*=sc;ch*=sc;id=floor(P/vec2(cw,ch));c0=(id+.5)*vec2(cw,ch);n=h21(id+3.7);}
    vec2 mv=sampleMain(v,0.,true);float gv=echoSum(v);
    float x=mv.r+gv*(1.-.72*mv.g);
    float lod=log2(max(max(cw*.75,uBlur*.5),1.));
    vec2 cp=c0/uRes,mc=sampleMain(cp,lod,false);float gc=big>.05?mix(gv,echoSum(cp),big):gv;
    float l=clamp(mc.r+gc*(1.-.72*mc.g),0.,1.);
    if(x>.818){float e=x-.818;x=.818+.223*e/(.223+e);}
    float gi=min(15.,floor(l*12.51+n*3.25));vec2 f=fract(P/vec2(cw,ch));f.y=1.-f.y;
    float gl=texelFetch(uType,ivec2(int(gi)*8+int(f.x*8.),int(f.y*12.)),0).r;
    float a=clamp(uAscii*(.45+.75*zone)*clamp((n-.21)*3.5+big*2.,0.,1.)*clamp(l*13.,0.,1.),0.,1.);
    float y=x+a*(gl*(.27+.91*l)*(.78+.22*n)+.12*l-x*.82);
    if(uDots>.002){vec2 g=P/(cw*2.),k=floor(g),dp=(k+.5)*cw*2./uRes;float dlod=log2(max(max(cw*1.5,uBlur*.5),1.));vec2 md=sampleMain(dp,dlod,false);float L=clamp(md.r+gv*(1.-.72*md.g),0.,1.),d=length(fract(g)-.5);y=mix(y,smoothstep(.62*sqrt(L)+.08,.62*sqrt(L)-.08,d)*.92,uDots*zone);}
    y=clamp(y,0.,1.);
    float paper=mix(.035+y*.93,.925-y*.90,uNeg);
    float t=h21(P+vec2(uFrame*17.13,uFrame*5.71))+h21(P.yx+vec2(uFrame*3.7,uFrame*11.9))-1.;
    paper+=t*uGrain*(.014+.090*min(1.,mix(y,1.-y,uNeg*.75)*2.4));
    vec3 col=vec3(paper);
    float pos=1.-step(.5,uNeg);
    if(pos>.5){
      float mid=smoothstep(.02,.30,y)*(1.-.48*smoothstep(.68,1.,y));
      vec3 tinted=(col+(uTint-1.)*.015*(1.-y))*mix(vec3(1.),uTint,mid);
      col=mix(col,tinted,pos);
    }
    col*=1.-uDark;
    o=vec4(clamp(col,0.,1.),1.);
  }`;
  const KEEP = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uL;void main(){vec2 d=1.5/vec2(textureSize(uL,0))*2.;vec2 s=vec2(0.);for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)s+=texture(uL,v+vec2(i,j)*d).rg;o=vec4(s/9.,0,1);}`;
  /* the pulse glitch: whole bands are read from earlier frames, shifted, held or turned over */
  const TEAR = HEAD + NOISE + `in vec2 v;out vec4 o;uniform sampler2DArray uPage;uniform sampler2D uRow;uniform vec2 uRes;uniform float uOn,uRough,uFrame;
  void main(){vec2 P=gl_FragCoord.xy;float lay=texelFetch(uRow,ivec2(0,0),0).a,y=P.y-.5,x=P.x-.5,neg=0.;
    if(uRough>.01){float z=1.+floor(uRough*uRough*5.*uRes.y/540.);vec2 c=floor(P/z)+uFrame*.13;x+=(h21(c)+h21(c+9.1)-1.)*uRough*uRough*9.*uRes.y/540.;y+=(h21(c+4.3)+h21(c+7.7)-1.)*uRough*uRough*5.*uRes.y/540.;}
    if(uOn>.5){vec4 r=texelFetch(uRow,ivec2(0,int(clamp(y,0.,uRes.y-1.))+1),0);x=mod(x+r.g,uRes.x);y=r.b;lay=r.r;neg=r.a;}
    vec3 c=texelFetch(uPage,ivec3(int(clamp(x,0.,uRes.x-1.)),int(clamp(y,0.,uRes.y-1.)),int(lay+.5)),0).rgb;
    c=mix(c,.90*(1.-c),step(.5,neg));o=vec4(c,1.);}`;


  function start(canvas, opt) {
    opt = opt || {};
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opt.keep });
    if (!gl) return null;
    if (!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;

    let fine = false, P = null, body = null, empty = null, parts = null, type = null, lamp = null;
    let W = 0, H = 0, S = 1, half = [1, 1], T = null, row = null, rows = null, page = 0, pages = 0, echoAt = 0, echoT = 0, oldLay = 0;
    let lost = false, metalWarm = false, lastLetters = null, lastW = 0, lastH = 0, lastR0 = .33, savedBody = null;
    const NE = 32, NP = 6, COLD_FILM = [5, 7, 10, 14, 18, 26], WARM_FILM = [2, 3, 3, 3, 3, 2];
    const lampD = new Uint8Array(128), dropsBuf = new Float32Array(96), layBuf = new Float32Array(16);
    const zeroRing = [0, 0, 0, 0], resArr = [0, 0], hfArr = [0, 0], noTurn = [-1, 0, 0, 0], humSpecArr = [0, 0], tintArr = [1, 1, 1];
    const uSplat = { uHalf: hfArr, uR: 0, uPx: 0 }, uMask = { uS: null, uNorm: 0, uIso: .36 }, uHalfU = { uS: null };
    const uFilm = { uS: null, uM: null, uDx: 0 }, uWave = { uS: null, uM: null, uHalf: hfArr, uC: .42, uDamp: 1, uDrop: dropsBuf, uDrops: 0, uRing: zeroRing };
    const uLight = { uMap: null, uFilm: null, uWave: null, uLamp: null, uHalf: hfArr, uRes: resArr, uHumSpec: humSpecArr, uNorm: 0, uIso: .36, uT: 0, uDome: 0, uRel: 0, uRip: 1, uTubes: 0, uTubeW: 0, uSoft: 0, uPanel: 0, uAmb: .95, uRot: 0, uHum: 0, uSwell: 0, uRim: 0, uRimW: 0, uTube0: .22, uKind: 0 };
    const uKeep = { uL: null };
    const uPrint = { uL: null, uType: null, uEcho: null, uRes: resArr, uNeg: 1, uGrain: 0, uAscii: 0, uBlur: 0, uFrame: 0, uT: 0, uCellW: 8, uDark: 0, uDots: 0, uBig: 0, uTint: tintArr, uLay: layBuf, uOld: null, uTurn: noTurn, uHalf: half, uOldLay: 0 };
    const uTear = { uPage: null, uRow: null, uRes: resArr, uOn: 0, uRough: 0, uFrame: 0 };

    function tex(w, h, int, fmt, type_, data, filt, mip) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, type_, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    }
    function target(w, h, kind, mip) {
      const t = kind === 8 ? tex(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR, mip) : kind === 32 && fine ? tex(w, h, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.LINEAR, mip) : tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR, mip);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f, w, h };
    }
    function stack(w, h, n, filt) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, filt);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
      const f = []; for (let i = 0; i < n; i++) { const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, i); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); f.push(b); }
      return { t, f, w, h, n, array: true };
    }
    const drop = o => { if (!o) return; gl.deleteTexture(o.t); [].concat(o.f).forEach(f => gl.deleteFramebuffer(f)); };
    function use(p, set) {
      gl.useProgram(p.p); let unit = 0;
      for (const k in set) { const q = p.u[k]; if (!q) continue; const v = set[k];
        if (q.t === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.t || v); gl.uniform1i(q.l, unit++); }
        else if (q.t === gl.SAMPLER_2D_ARRAY) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, v.t || v); gl.uniform1i(q.l, unit++); }
        else if (q.t === gl.INT) gl.uniform1i(q.l, v); else if (q.t === gl.FLOAT) typeof v === 'number' ? gl.uniform1f(q.l, v) : gl.uniform1fv(q.l, v); else if (q.t === gl.FLOAT_VEC2) gl.uniform2fv(q.l, v); else if (q.t === gl.FLOAT_VEC3) gl.uniform3fv(q.l, v); else gl.uniform4fv(q.l, v); }
    }
    function full(p, set, f, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.bindVertexArray(empty); use(p, set); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    function vbuf(sizes, div) { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); const st = sizes.reduce((a, c) => a + c, 0) * 4; let o = 0; sizes.forEach((s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, st, o); if (div) gl.vertexAttribDivisor(i, 1); o += s * 4; }); const q = { v, b, n: 0, set(d, n) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); q.n = n; } }; return q; }

    function uploadLetters(img) {
      if (!img || !type || lost || gl.isContextLost()) return;
      gl.bindTexture(gl.TEXTURE_2D, type); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
    }

    function init() {
      if (gl.isContextLost()) return false;
      const hf = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
      if (!hf) return false;
      fine = !!(gl.getExtension('EXT_color_buffer_float') && gl.getExtension('OES_texture_float_linear'));   // thickness and ripples are read as slopes, so they want full precision
      const jobs = [];
      const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
      const prog = (v, f) => { const o = { p: gl.createProgram(), u: {} }, a = sh(gl.VERTEX_SHADER, v), b = sh(gl.FRAGMENT_SHADER, f); gl.attachShader(o.p, a); gl.attachShader(o.p, b); gl.linkProgram(o.p); jobs.push([o, a, b]); return o; };
      P = { splat: prog(SPLAT_V, SPLAT_F), mask: prog(QUAD, MASK), half: prog(QUAD, HALF), film: prog(QUAD, FILM), wave: prog(QUAD, WAVE), light: prog(QUAD, LIGHT), print: prog(QUAD, PRINT), keep: prog(QUAD, KEEP), tear: prog(QUAD, TEAR) };
      body = Jelly.start(gl, opt, savedBody);
      for (const [o, a, b] of jobs) { if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) throw new Error([gl.getProgramInfoLog(o.p), gl.getShaderInfoLog(a), gl.getShaderInfoLog(b)].join('\n')); const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(o.p, i); o.u[k.name.replace('[0]', '')] = { l: gl.getUniformLocation(o.p, k.name), t: k.type, n: k.size }; } }
      empty = gl.createVertexArray();
      parts = vbuf([4]);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      type = tex(128, 12, gl.R8, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(128 * 12), gl.NEAREST);
      lamp = tex(64, 2, gl.R8, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(128), gl.NEAREST);
      T = null; row = null; rows = null; W = 0; H = 0; page = 0; pages = 0; echoAt = 0; echoT = 0; oldLay = 0; metalWarm = false;
      if (lastLetters) uploadLetters(lastLetters);
      if (lastW > 0 && lastH > 0) resize(lastW, lastH, lastR0);
      return true;
    }

    function resize(w, h, r0) {
      lastW = w; lastH = h; lastR0 = r0;
      if (lost || gl.isContextLost()) return;
      if (w === W && h === H && T) return;
      W = w; H = h; canvas.width = w; canvas.height = h; S = r0 * Math.min(w, h); half[0] = w / 2 / S; half[1] = h / 2 / S; resArr[0] = w; resArr[1] = h; body.resize(w, h);
      if (T) { Object.values(T).flat().forEach(drop); gl.deleteTexture(row); }
      const k = 460 / Math.min(w, h), mw = Math.round(w * k), mh = Math.round(h * k), lv = []; let a = mw >> 1, b = mh >> 1; for (let i = 0; i < 6; i++) { lv.push({ m: target(a, b), a: target(a, b, 32), b: target(a, b, 32), w: a, h: b }); a = Math.max(4, a >> 1); b = Math.max(4, b >> 1); }
      const ek = Math.min(1, 300 / Math.min(w, h));
      T = { map: target(mw, mh), mask: target(mw, mh, 8), lv: lv.map(l => l.m), fa: lv.map(l => l.a), fb: lv.map(l => l.b), w0: target(mw >> 1, mh >> 1, 32), w1: target(mw >> 1, mh >> 1, 32), light: target(w, h, 16, true), old: target(w, h, 16, true), echo: stack(Math.round(w * ek), Math.round(h * ek), NE, gl.LINEAR), page: stack(w, h, NP, gl.NEAREST) };
      rows = new Float32Array((h + 1) * 4); row = tex(1, h + 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, rows, gl.NEAREST); page = pages = 0; metalWarm = false;
    }

    if (!init()) return null;

    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      lost = true;
      metalWarm = false;
      if (body) { savedBody = { seeds: body.seeds.slice(), lite: body.lite }; if (body.dispose) body.dispose(); }
      if (opt.onLost) opt.onLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      try {
        lost = false;
        if (!init()) { lost = true; return; }
        if (opt.onRestore) opt.onRestore();
      } catch (err) {
        lost = true;
        console.error('WebGL context restore failed', err);
      }
    });

    /* the pulse glitch, line by line as in VJ-001: bands of older frames, shifted, held, repeated in threes or inverted */
    function tear(step, strength, hard) {
      if (strength < .1 || pages < 2) return false;
      const N = i => ((i % NP) + NP) % NP, R = Fields.rng((Math.floor(step) * 3781 + 9189) >>> 0), cur = page;
      for (let y = 0; y < H; y++) { const i = (y + 1) * 4; rows[i] = cur; rows[i + 1] = 0; rows[i + 2] = y; rows[i + 3] = 0; }
      const n = 1 + Math.floor(strength * 9.1), valid = Math.min(NP - 1, pages - 1);
      for (let j = 0; j < n; j++) {
        const y0 = Math.floor(H * R()), th = R(), hh = 1 + Math.floor(H * (.003 + .068 * Math.pow(th, 5)) * Math.min(strength * 1.22, 1.15)), lag = 1 + (R() * Math.min(4, valid) | 0), big = R();
        const shift = Math.floor((R() - .5) * W * (.064 + .64 * big * big * big) * strength), hold = R() < .29, neg = (hard > .68 || strength > .66) && R() < .14, rep = R() < .34;
        for (let y = y0; y < Math.min(H, y0 + hh); y++) { const i = (y + 1) * 4; rows[i] = N(cur - lag); rows[i + 1] = shift + (rep ? (Math.floor((y - y0) / 2) % 3) * 4 : 0); rows[i + 2] = hold ? y0 : y; rows[i + 3] = neg ? 1 : 0; }
      }
      if (strength > .18) { const y0 = R() * H | 0, hh = Math.floor(.176 * H * strength); for (let y = y0; y < Math.min(H, y0 + hh); y += 2) { const i = (y + 1) * 4; rows[i] = N(cur - Math.min(valid, 2)); rows[i + 1] = (R() - .5) * W * .083 * strength; rows[i + 2] = y; rows[i + 3] = 0; } }
      return true;
    }

    /* the metal, written into the same plate as the jellyfish */
    function metal(s) {
      const z = s.size || 1, g = s.gel, N = g.N, d = metal.d && metal.d.length === N * 4 ? metal.d : (metal.d = new Float32Array(N * 4));
      hfArr[0] = half[0] / z; hfArr[1] = half[1] / z;
      for (let i = 0; i < N; i++) { d[i * 4] = g.x[i]; d[i * 4 + 1] = g.y[i]; d[i * 4 + 2] = g.qx[i]; d[i * 4 + 3] = g.qy[i]; } parts.set(d, N);
      const rs = g.gap * 3.5, norm = 3.5 * 3.5 * Math.PI / 4, m = T.map;
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.f); gl.viewport(0, 0, m.w, m.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      uSplat.uR = rs; uSplat.uPx = S * z * m.w / W; use(P.splat, uSplat); gl.bindVertexArray(parts.v); gl.drawArrays(gl.POINTS, 0, N);
      gl.disable(gl.BLEND);
      uMask.uS = m; uMask.uNorm = norm; full(P.mask, uMask, T.mask.f, T.mask.w, T.mask.h);
      for (let i = 0; i < T.lv.length; i++) { uHalfU.uS = i ? T.lv[i - 1] : T.mask; const q = T.lv[i]; full(P.half, uHalfU, q.f, q.w, q.h); }
      const counts = metalWarm ? WARM_FILM : COLD_FILM;
      let up = null;
      for (let i = T.lv.length - 1; i >= 0; i--) {
        const q = T.lv[i], dx = 2 * hfArr[1] / q.h, n = counts[i]; let a = T.fa[i], b = T.fb[i];
        if (!up) { if (!metalWarm) { gl.bindFramebuffer(gl.FRAMEBUFFER, a.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } up = a; }
        uFilm.uM = q; uFilm.uDx = dx;
        for (let k = 0; k < n; k++) { uFilm.uS = k ? a : up; full(P.film, uFilm, b.f, b.w, b.h); const c = a; a = b; b = c; }
        T.fa[i] = a; T.fb[i] = b; up = a;
      }
      metalWarm = true;
      const film = up, wm = T.lv[0], nd = Math.min(24, s.drops.length);
      for (let i = 0; i < nd; i++) dropsBuf.set(s.drops[i], i * 4);
      const sub = s.dt > .02 ? 4 : 2, damp = Math.exp(-1.0 / 60 / sub * 2);
      uWave.uM = wm; uWave.uDamp = damp;
      for (let i = 0; i < sub; i++) {
        uWave.uS = T.w0; uWave.uDrops = i ? 0 : nd; uWave.uRing = i ? zeroRing : s.ring;
        full(P.wave, uWave, T.w1.f, T.w1.w, T.w1.h); const c = T.w0; T.w0 = T.w1; T.w1 = c;
      }
      for (let i = 0; i < 64; i++) { lampD[i] = Math.max(0, Math.min(255, s.lamps[i] * 255)); lampD[i + 64] = Math.max(0, Math.min(255, s.panel[i] * 255)); }
      gl.bindTexture(gl.TEXTURE_2D, lamp); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 2, gl.RED, gl.UNSIGNED_BYTE, lampD);
      uLight.uMap = m; uLight.uFilm = film; uLight.uWave = T.w0; uLight.uLamp = lamp; uLight.uNorm = norm; uLight.uT = s.t; uLight.uDome = s.dome; uLight.uRel = s.relief;
      uLight.uTubes = s.tubes; uLight.uTubeW = s.tubeW; uLight.uSoft = s.softbox; uLight.uPanel = s.panelL; uLight.uAmb = s.amb === undefined ? .95 : s.amb; uLight.uRot = s.rot;
      if (s.humSpec) { humSpecArr[0] = s.humSpec[0]; humSpecArr[1] = s.humSpec[1]; } else { humSpecArr[0] = 0; humSpecArr[1] = 0; }
      uLight.uHum = s.hum; uLight.uSwell = s.swell; uLight.uRim = s.rim; uLight.uRimW = s.rimW; uLight.uKind = s.kind;
      full(P.light, uLight, T.light.f, W, H);
    }

    // keep the plate that is on screen now: it leaves while the next one arrives
    function turn() {
      if (lost || gl.isContextLost() || !T) return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.light.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.old.f);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, T.old.t); gl.generateMipmap(gl.TEXTURE_2D);
      echoAt = (echoAt + 1) % NE; echoT = 0; uKeep.uL = T.light; full(P.keep, uKeep, T.echo.f[echoAt], T.echo.w, T.echo.h); oldLay = echoAt;
    }
    function draw(s) {
      if (lost || gl.isContextLost() || !T) return;
      if (s.metal) metal(s.metal); else { metalWarm = false; body.light(s.body, T.light); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, T.light.t); gl.generateMipmap(gl.TEXTURE_2D);
      // keep a small copy: earlier moments come back as larger, softer layers
      echoT += s.dt; if (echoT > 1 / 16) { echoT %= 1 / 16; echoAt = (echoAt + 1) % NE; uKeep.uL = T.light; full(P.keep, uKeep, T.echo.f[echoAt], T.echo.w, T.echo.h); }
      layBuf.fill(0);
      for (let i = 0; i < s.layers.length && i < 4; i++) { const q = s.layers[i]; layBuf[i * 4] = (echoAt - Math.min(NE - 1, Math.round(q[0] * 16)) + NE * 2) % NE; layBuf[i * 4 + 1] = q[1]; layBuf[i * 4 + 2] = 0; layBuf[i * 4 + 3] = q[2]; }
      page = (page + 1) % NP; pages++;
      const frame24 = Math.floor(s.t * 24) % 997;
      uPrint.uL = T.light; uPrint.uType = type; uPrint.uEcho = T.echo; uPrint.uNeg = s.neg; uPrint.uGrain = s.grain; uPrint.uAscii = s.ascii; uPrint.uBlur = s.blur * H / 1080;
      uPrint.uFrame = frame24; uPrint.uT = s.t; uPrint.uCellW = W >= 1500 ? 10 : W >= 1000 ? 8 : 6; uPrint.uDark = s.dark; uPrint.uDots = s.dots; uPrint.uBig = s.big;
      if (s.tint) { tintArr[0] = s.tint[0]; tintArr[1] = s.tint[1]; tintArr[2] = s.tint[2]; } else { tintArr[0] = tintArr[1] = tintArr[2] = 1; }
      uPrint.uOld = T.old; uPrint.uTurn = s.turn || noTurn; uPrint.uOldLay = oldLay;
      full(P.print, uPrint, T.page.f[page], W, H);
      if (!s.metal) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); body.ink(s.body); gl.disable(gl.BLEND); }
      const on = tear(s.step, s.tear, s.hard); rows[3] = page; gl.bindTexture(gl.TEXTURE_2D, row);
      if (on) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, H + 1, gl.RGBA, gl.FLOAT, rows); else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, rows.subarray(0, 4));
      uTear.uPage = T.page; uTear.uRow = row; uTear.uOn = on ? 1 : 0; uTear.uRough = s.rough; uTear.uFrame = frame24;
      full(P.tear, uTear, null, W, H);
    }
    return {
      gl, get body() { return body; }, get lost() { return lost; }, draw, turn, resize,
      letters(img) { lastLetters = img; uploadLetters(img); },
      get half() { return half; }, get S() { return S; }, get W() { return W; }, get H() { return H; }
    };
  }
  const api = { start, TINT, tintAt, spectrum };
  if (typeof window !== 'undefined') window.Stage = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
