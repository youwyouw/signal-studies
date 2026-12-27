/* body.js
   The jellyfish. A field (fields.js) holds the pattern of one animal; the GPU deforms it with a travelling
   contraction and reads it as film, rays, rings, spiral or dot matrix. At rest every deformation is zero,
   so the outline is an exact circle. The result is one plate of light, which screen.js prints. */
(function () {
  const TAU = Math.PI * 2, GOLD = Math.PI * (3 - Math.sqrt(5)), EXT = typeof Fields !== 'undefined' ? Fields.EXT : 1.06, NP = 6, ND = 3600, RIM = 3.1 / 3.232;   // RIM: where the resting outline lands on screen, in body units
  // matrix fills the frame (3600), spiral needs fewer (1368), polar fills 18 complete 192-ray rings (3456)
  const mixN = lay => lay <= 1 ? ND * (1 - .62 * Math.max(0, lay)) : ND * (.38 + .58 * Math.min(1, lay - 1));
  function morph(initial) {
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const M = { active: false, a: initial || 0, b: initial || 0, front: -1, mix: 0, u: 0, dur: 1.35 };
    M.snap = sp => { M.active = false; M.a = sp; M.b = sp; M.front = -1; M.mix = 0; M.u = 0; return M; };
    M.start = (from, to, opt) => {
      if (from === to) return M.snap(to);
      M.active = true; M.a = from; M.b = to; M.u = 0;
      M.dur = Math.max(.2, opt && opt.dur ? opt.dur : 1.35);
      M.front = 0; M.mix = 0;
      return M;
    };
    M.step = dt => {
      if (!M.active) return M;
      M.u = Math.min(1, M.u + Math.max(0, dt) / M.dur);
      if (M.u >= 1) return M.snap(M.b);
      const e = M.u * M.u * (3 - 2 * M.u);
      M.front = e * 1.08;
      M.mix = smooth(.08, .92, M.u);
      return M;
    };
    return M;
  }
  const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\nconst float PI=3.14159265359,TAU=6.28318530718;\n#define NP ' + NP + '\n#define EXT ' + EXT.toFixed(4) + '\n#define RIM ' + RIM.toFixed(5) + '\n';

  const PERLIN = `
  vec3 g3(vec3 p){vec3 q=fract(p*vec3(.1031,.1030,.0973));q+=dot(q,q.yxz+33.33);return normalize(fract((q.xxy+q.yxx)*q.zyx)*2.-1.+1e-4);}
  float perlin(vec3 p){vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
    #define D(o) dot(g3(i+o),f-o)
    return mix(mix(mix(D(vec3(0,0,0)),D(vec3(1,0,0)),u.x),mix(D(vec3(0,1,0)),D(vec3(1,1,0)),u.x),u.y),mix(mix(D(vec3(0,0,1)),D(vec3(1,0,1)),u.x),mix(D(vec3(0,1,1)),D(vec3(1,1,1)),u.x),u.y),u.z);}`;
  const NOISE = `
  float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
  float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}`;

  /* The body. uPulse = (age in s, angle where it starts, strength, period). */
  const BODY = PERLIN + `
  uniform vec4 uPulse[NP];uniform float uLag,uTwist,uT,uFlowT,uIdle,uSq,uFlesh,uAlarm,uStep19,uDim,uNoise;
  uniform vec2 uRes,uTilt,uPan;uniform float uPx;
  uniform sampler2D uFA,uFB;uniform float uFront;
  float beat(float q){
    if(q<=0.)return 0.;
    if(q<.20){float x=q/.20;return x*x*(3.-2.*x);}
    if(q<.52){float x=(q-.20)/.32;return 1.-x*x*(3.-2.*x);}
    return -.075*sin((q-.52)*15.)*exp(-(q-.52)*6.5);
  }
  vec2 squeeze(float th,float u,float late){
    float c=0.,l=0.;
    for(int i=0;i<NP;i++){vec4 p=uPulse[i];if(p.z<=0.)continue;
      float d=abs(mod(th-p.y+PI,TAU)-PI)/PI;
      float q=(p.x-uLag*(d*.62+u*u*.16)-late)/p.w;
      c+=p.z*beat(q);l+=p.z*beat(q-.085);}
    return clamp(vec2(c,l),-.2,1.1)*uSq;
  }
  float shrink(vec2 c,float u){float f=smoothstep(.78,1.,u);return (1.-c.x*(.12+.19*smoothstep(0.,1.,u))-f*.075*c.y+f*.05*(c.x-c.y))*(1.+uIdle);}
  vec3 body(vec2 p,float late,float lift){
    float u=length(p),th=atan(p.y,p.x);
    vec2 c=squeeze(th,u,late);float f=smoothstep(.76,1.,u),m=cos(th*32.)*f*max(c.x,0.);
    float s=shrink(c,u)+m*.016;
    float a=th+(uTwist*(1.+1.3*c.x))*(1.-min(u,1.));
    float in1=uFlesh*smoothstep(.76,.50,u)*smoothstep(.0,.16,u);
    float w1=sin(th*8.+uT*.9+sin(uT*.31)*2.),w2=sin(th*3.-uT*.63+u*7.),w3=sin(th*5.+uT*.47-u*11.);
    s+=in1*(.030*w1*(1.+.6*sin(th*2.+uT*.23))+.042*w2+.026*w3);a+=in1*(.040*w2*sin(uT*.41)+.030*w3);
    if(uNoise>.0005){float w=smoothstep(1.,.78,u)*smoothstep(.0,.10,u)*uNoise;vec3 q=vec3(p*2.6,uT*.45);a+=w*perlin(q)*1.2/max(u,.25);s+=w*perlin(q+19.7);}
    float z=.20-(.40+.36*c.x)*u*u*(1.-.17*u*u)-f*.14*c.y+m*.05+in1*(.10*w1*smoothstep(.62,.40,u)+.05*w2)+lift;
    return vec3(vec2(cos(a),sin(a))*u*s,z);
  }
  vec3 eye(vec3 w){
    float a=cos(uTilt.x),b=sin(uTilt.x),c=cos(uTilt.y),d=sin(uTilt.y);
    vec3 q=vec3(w.x,w.y*a-w.z*b,w.y*b+w.z*a);q=vec3(q.x*c+q.z*d,q.y,q.z*c-q.x*d);
    float k=3.1/(3.1-q.z);return vec3(q.xy*k,k);
  }
  vec2 toClip(vec2 e){return (e*uPx+uPan)/(uRes*.5);}
  float grown(float u){return smoothstep(uFront+.05,uFront-.05,u);}
  vec4 F(vec2 p,float lod){
    vec2 q=p/EXT*.5+.5;
    if(uFront<0.)return textureLod(uFA,q,lod);
    float g=grown(length(p));
    if(g<=0.)return textureLod(uFA,q,lod);
    if(g>=1.)return textureLod(uFB,q,lod);
    return mix(textureLod(uFA,q,lod),textureLod(uFB,q,lod),g);
  }
  float packet(float u,float th){
    float s=0.;for(int i=0;i<NP;i++){vec4 p=uPulse[i];if(p.z<=0.)continue;float x=(u-p.x*.95+.02)/.055;s+=p.z*exp(-x*x)*step(0.,p.x);}
    float k=floor((th/TAU+.5)*220.),h=fract(sin(k*12.9898)*43758.547),g=fract(h*57.31);
    float w=fract(u*1.7-uFlowT*(.10+.16*g)+h);s+=smoothstep(.90,.93,w)*smoothstep(1.,.97,w)*.8;
    if(uAlarm>.001){float q=floor((th/TAU+1.)*19.),a1=mod(uStep19-q,19.),a2=mod(uStep19*2.+q,19.);s=s*(1.-.7*uAlarm)+uAlarm*(2.3*exp(-a1*.62)*step(a1,8.)+1.1*exp(-a2*.9)*step(a2,5.));}
    return s;
  }
  /* water around the body: a ring front and one counter-rotating pair per contraction */
  vec2 flow(vec2 p){
    float r=length(p),th=atan(p.y,p.x);vec2 n=p/max(r,1e-3),v=vec2(0.);
    for(int k=0;k<NP;k++){vec4 q=uPulse[k];if(q.z<=0.)continue;float dd=abs(mod(th-q.y+PI,TAU)-PI)/PI,ag=q.x-uLag*dd*.62-.16*q.w;if(ag<0.)continue;
      float fr=.90+ag*.62,x=(r-fr)/(.075+.05*ag),e=q.z*exp(-x*x)*exp(-ag*.62);v+=n*e*(1.-.25*x)+vec2(-n.y,n.x)*e*x*.7;
      for(float s=-1.;s<2.;s+=2.){float a=q.y+PI+s*(.50+.10*ag);vec2 c=vec2(cos(a),sin(a))*(.84+.42*(1.-exp(-ag*.8))),d=p-c;float r2=dot(d,d);v+=s*q.z*exp(-ag*.40)*smoothstep(0.,.4,ag)*vec2(-d.y,d.x)*.17/(r2+.022)*exp(-r2*1.9);}}
    float fl=sin(p.x*1.9+uT*.07)+sin(p.y*2.3-uT*.05+p.x);v+=.05*vec2(cos(fl*2.),sin(fl*2.));return v;
  }`;

  const QUAD = HEAD + 'out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0,1);}';

  const SURF_V = HEAD + BODY + `layout(location=0)in vec2 a;out vec2 p;out float c;out vec2 e;
  void main(){p=a;float u=length(a);vec2 q=squeeze(atan(a.y,a.x),u,0.);c=q.x;vec3 s=eye(body(a,0.,0.));e=s.xy;gl_Position=vec4(toClip(s.xy),0,1);}`;
  const SURF_F = HEAD + BODY + `in vec2 p;in float c;in vec2 e;out vec4 o;uniform float uA,uGloss,uFlow,uEdge,uEdgeW;
  void main(){
    float u=length(p);vec4 f=F(p,0.);float y=f.r,h=.010;
    vec2 g=vec2(F(p+vec2(h,0),3.2).r-F(p-vec2(h,0),3.2).r,F(p+vec2(0,h),3.2).r-F(p-vec2(0,h),3.2).r)/(2.*h);
    vec3 N=normalize(vec3(-g*.085+p*.62,1.));float la=uT*.11;vec3 L=normalize(vec3(cos(la)*.62,sin(la)*.62,.72));
    float sp=pow(max(dot(N,L),0.),34.)*uGloss*smoothstep(1.,.96,u);
    float seam=exp(-pow((u-uFront)/.014,2.))*smoothstep(-.01,.05,uFront)*(1.-smoothstep(.94,1.04,uFront));
    float sm=seam*.9*mix(.55,1.,clamp(uA,0.,1.));
    float pk=packet(u,atan(p.y,p.x));float li=y*y*uDim*(1.+.75*max(c,0.))+sp+f.b*pk*uFlow*mix(.75,y*y*1.6,min(uAlarm,1.));
    float ed=uEdge*smoothstep(1.-uEdgeW-.006,1.-uEdgeW,u)*smoothstep(1.002,.997,u);
    o=vec4(li*uA+sm+ed,(li*uA+sm)*u+ed,0.,1.);
  }`;

  /* every line in the piece. MODE 0 rays, 1 rings, 2 tentacles, 3 ribs of the oral arms, 4 water, 5 golden-angle web.
     Each mode is compiled on its own, which keeps start-up short. */
  const LINE_V = mode => HEAD + '#define MODE ' + mode + '\n' + NOISE + BODY + `
  layout(location=0)in vec2 a;out vec4 d;flat out float wat;
  uniform float uN,uLen,uAmp,uWid,uKnob,uBead,uA,uRelief,uStep,uFlow,uCols,uClust,uDiv,uFib;
#if MODE==0
  // a new ray is inserted wherever its neighbours have drifted too far apart
  float u0(float i){float k=mod(i,16.);return k<.5?.05:mod(k,8.)<.5?.092:mod(k,4.)<.5?.183:mod(k,2.)<.5?.367:.733;}
  vec2 path(float i,float t){float s=u0(i),u=mix(s,1.,t),th=i/uN*TAU;vec2 p=vec2(cos(th),sin(th))*u;float h=F(p,4.5).r;th+=(h-.4)*.045*uRelief*smoothstep(0.,.15,t)*smoothstep(1.,.86,u)/max(u,.12);return vec2(cos(th),sin(th))*u;}
  vec3 P3(float i,float t){vec2 p=path(i,t);return body(p,0.,F(p,4.5).r*.05*uRelief);}
#elif MODE==1
  vec2 path(float i,float t){float u=mix(.045,1.,pow(i/(uN-1.),.94)),th=t*TAU;vec2 q=vec2(cos(th),sin(th));float h=F(q*u,3.6).r;u+=(h-.42)*.060*uRelief*smoothstep(1.,.88,u)*smoothstep(.02,.2,u);return q*u;}
  vec3 P3(float i,float t){vec2 p=path(i,t);return body(p,0.,F(p,3.6).r*.05*uRelief);}
#elif MODE==2
  float tlen(float i){return uLen*(.62+.55*h11(i*3.7+1.)+(mod(i,3.)<.5?.28:0.));}
  vec3 P3(float i,float t){
    float a=(i+.5+(h11(i+7.)-.5)*.5)/uN*TAU,s=t*tlen(i);if(uClust>.5){float g=floor(a/TAU*uClust);a=(g+.5+(a/TAU*uClust-g-.5)*.62)/uClust*TAU;}vec2 q=vec2(cos(a),sin(a));
    vec3 r=body(q,s*.85,0.);float R=length(r.xy),w=uAmp*pow(s,1.35),l=w*(sin(a*5.+s*7.-uT*1.15+i*2.4)+.55*sin(s*15.-uT*1.9+i*1.3));
    vec2 n=r.xy/max(R,1e-4);return vec3(n*(R+s)+vec2(-n.y,n.x)*l,r.z-s*.30);
  }
#elif MODE==3
  vec3 P3(float i,float t){
    float m=mod(i,4.),s=floor(i/4.)/(uN/4.),R=.05+s*uLen,a=m*TAU/4.+s*2.5+.22*sin(s*5.-uT*.55+m)+uTwist*(1.-min(R,1.));
    float w=(.022+.115*pow(1.-s,.8)*smoothstep(0.,.08,s))*(1.+.34*sin(s*96.+m)+.22*sin(s*41.-uT*.9)),x=t*2.-1.;
    vec2 r=vec2(cos(a),sin(a)),tn=normalize(vec2(-r.y,r.x)*2.5*R+r*uLen),nn=vec2(-tn.y,tn.x),p=r*R+nn*x*w+tn*(.022*sin(s*140.+x*2.6+m)*(.3+abs(x)));
    vec2 c=squeeze(atan(p.y,p.x),1.,s*.75);return vec3(p*(1.-c.x*.20*(1.-s*.6)),-.32-.35*s+.05*x*sin(s*96.));
  }
#elif MODE==5
  vec2 seed(float i){float t=i*(${GOLD.toFixed(12)}+uDiv);return vec2(cos(t),sin(t))*sqrt((i+.5)/uN);}
  vec2 path(float i,float t){return seed(i+uFib*t);}
  vec3 P3(float i,float t){vec2 p=path(i,t);return body(p,0.,F(p,4.).r*.05*uRelief);}
#endif
  void main(){
    float i=float(gl_InstanceID),t=a.x,hw=uWid,li=1.,u=1.;vec2 tg;vec3 e;
#if MODE==4
    vec2 g=vec2(mod(i,uCols),floor(i/uCols)),p=(g-vec2(uCols,ceil(uN/uCols))*.5+.5)*uStep,vel=flow(p);
    float m=length(vel);tg=vel/max(m,1e-3);li=(.12+.95*smoothstep(.05,.75,m))*smoothstep(.95,1.03,length(p)/RIM);
    e=vec3(p+vel*uStep*.95+tg*(t-.5)*uStep*(.10+1.25*m),1.);
#elif MODE==5
    vec3 e0=eye(P3(i,0.)),e1=eye(P3(i,1.));tg=e1.xy-e0.xy;tg/=max(length(tg),1e-6);e=t<.5?e0:e1;
    vec2 A=path(i,0.),B=path(i,1.),q=t<.5?A:B;u=length(q);vec4 f=F(q,2.2);float y=f.r;hw=.0006+.0045*y*y;
    li=smoothstep(.30,.06,distance(A,B))*step(i+uFib,uN)*((.045+1.05*y*y)*uDim+f.b*packet(u,atan(q.y,q.x))*uFlow);
#else
    vec3 w=P3(i,t);e=eye(w);vec3 e0=eye(P3(i,max(t-.004,0.))),e1=eye(P3(i,min(t+.004,1.)));tg=e1.xy-e0.xy;tg/=max(length(tg),1e-6);
#endif
#if MODE==0
    vec2 q=path(i,t);u=length(q);vec4 f=F(q,1.6);float y=f.r,s=u0(i);hw=(.0007+.0135*pow(y,1.15)*min(1.,u/.09))*smoothstep(0.,.06,t+.02);
    float tip=exp(-pow((u-s)/.014,2.));hw=max(hw,.0085*tip*step(.06,s));li=(.16+.95*y*y)*uDim+f.b*packet(u,atan(q.y,q.x))*uFlow+.5*tip;
#elif MODE==1
    vec2 q=path(i,t);u=length(q);vec4 f=F(q,1.3);float y=f.r;hw=.0006+.0105*pow(y,1.15);li=(.13+.98*y*y)*uDim+f.b*packet(u,atan(q.y,q.x))*uFlow;if(i>uN-1.5){hw=.0032;li=.95;}
#elif MODE==2
    float L=tlen(i),s=t*L,bd=pow(.5+.5*cos(s*TAU/.034+i),10.);hw*=1.-.66*t;hw+=uBead*bd*(1.-.4*t)+uKnob*exp(-pow((1.-t)*L/.0085,2.));
    li=(.42+.55*bd*step(1e-5,uBead)+.75*exp(-pow((1.-t)*L/.012,2.))*step(1e-5,uKnob))*(1.-.5*t*step(uKnob,1e-5));li+=1.6*exp(-pow((s-mod(uT*.5+h11(i)*3.,3.))/.03,2.));
#elif MODE==3
    li=mix(.10,.85,pow(abs(t*2.-1.),2.5))*smoothstep(1.,.72,i/uN)*mix(.10,1.,smoothstep(.90,1.04,length(w.xy)));u=.80;
#endif
    vec2 n=vec2(-tg.y,tg.x);float px=max(hw*uPx*e.z,0.),h1=max(px,.55);li*=px<.55?px/.55:1.;
    vec2 c=e.xy*uPx+n*a.y*(h1+1.);d=vec4(a.y*(h1+1.),h1,li*uA,clamp(u,0.,1.));wat=MODE==4?1.:0.;
    gl_Position=vec4((c+uPan)/(uRes*.5),0,1);
  }`;
  const LINE_F = HEAD + `in vec4 d;flat in float wat;out vec4 o;void main(){float c=clamp(d.y+.5-abs(d.x),0.,1.)*d.z;o=wat>.5?vec4(0,0,c,0):vec4(c,c*d.w,0,0);}`;

  /* one set of points, three lattices: square matrix, golden-angle spiral, nodes on rays */
  const DOT_V = HEAD + NOISE + BODY + `
  layout(location=0)in vec3 a;out vec3 d;flat out float sq;
  uniform float uN,uLay,uDiv,uA,uGap,uPR,uFlow,uGain;
  float solve(vec2 w,out vec2 rest){float r=length(w),th=atan(w.y,w.x),u=r;for(int i=0;i<3;i++){float m=min(u,1.);u=r/max(shrink(squeeze(th,u,0.),min(u,1.2)),.3)*(2.9+.40*m*m*(1.-.17*m*m))/3.1;}float a=th-uTwist*(1.-min(u,1.));rest=vec2(cos(a),sin(a))*u;return u;}
  void main(){
    float i=a.x;
    float st=h11(i*1.7);
    float k1=smoothstep(0.,1.,clamp(uLay*1.6-st*.6,0.,1.)),k2=smoothstep(0.,1.,clamp((uLay-1.)*1.6-st*.6,0.,1.));
    float r1=sqrt((i+.5)/uN),t1=i*(${GOLD.toFixed(12)}+uDiv);vec2 p1=vec2(cos(t1),sin(t1))*r1;
    float per=192.,ri=mod(i,per),ro=floor(i/per),rows=ceil(uN/per),r2=mix(.07,1.,(ro+.5*mod(ri,2.))/rows);float t2=ri/per*TAU+ro*uDiv*45.;vec2 p2=vec2(cos(t2),sin(t2))*r2;
    vec2 rest=mix(p1,p2,k2);
    vec3 e1=eye(body(rest,0.,F(rest,4.).r*.05));
    vec2 g=a.yz,rg;float ug=solve(g,rg);
    vec2 vel=flow(g);
    float outw=smoothstep(.995,1.03,ug);vec2 e0=g+vel*uGap*.9*outw;
    float sw=sin(k1*PI)*.9*(1.-r1);vec2 em=mix(e0,e1.xy,k1);em=mat2(cos(sw),sin(sw),-sin(sw),cos(sw))*em;
    vec2 ps=mix(rg,rest,k1);float us=length(ps);
    vec4 f=F(ps,mix(3.,2.6,k1));float y=f.r*step(us,1.0005)*mix(1.,step(i+.5,uN),k2);
    float pk=f.b*packet(us,atan(ps.y,ps.x))*uFlow;
    float sp=mix(uGap,1.7725/sqrt(uN)*.98,k1);sp=mix(sp,min(TAU*r2/per,.93/rows*1.35),k2*.8);
    float cov=clamp(y*y*uGain*mix(1.,.45+.55*uDim,min(uAlarm,1.))+pk*.8*mix(1.,y,min(uAlarm,1.)),0.,1.);
    float rad=sp*.56*sqrt(cov);
    float wv=length(vel)*outw;float idle=(1.-k1)*outw;rad=max(rad,idle*uGap*(.055+.30*smoothstep(.05,.8,wv)));
    float px=rad*uPx*mix(1.,e1.z,k1),h=max(px,.62),li=((.30+.72*y)*uDim+pk*.7)*(px<.62?px/.62:1.)*(px/.62)*(px<.62?1.:.62/px);
    li=mix(li,(.10+.8*wv)*(px<.62?px/.62:1.),idle);
    d=vec3(h,li*uA,clamp(us,0.,1.));sq=1.-k1;
    gl_Position=vec4(toClip(em),0,1);gl_PointSize=2.*h+3.;if(px<.05)gl_Position=vec4(9,9,9,1);
  }`;
  const DOT_F = HEAD + `in vec3 d;flat in float sq;out vec4 o;void main(){vec2 q=(gl_PointCoord-.5)*(2.*d.x+3.);float r=mix(length(q),max(abs(q.x),abs(q.y))*1.08,sq),c=clamp(d.x+.5-r,0.,1.)*d.y;o=vec4(c,c*d.z,0,0);}`;

  /* oral arms as folded film */
  const VEIL_V = HEAD + BODY + `layout(location=0)in vec2 a;out vec4 q;uniform float uLen,uWv,uHook;
  void main(){
    float s=a.x,x=a.y,m=float(gl_InstanceID),b=(m+.5)*TAU/4.+.10*sin(m*2.7),ds=s/14.,g=b;vec2 p=vec2(cos(b),sin(b))*.02;float sg=mod(m,2.)<.5?1.:-1.;
    for(int i=0;i<14;i++){float k=(float(i)+.5)*ds;g=b+.50*sin(k*2.7-uT*.27+m*1.9)*smoothstep(0.,.4,k)+.20*sin(k*6.3-uT*.46+m*4.1)*k+sg*uHook*pow(k,3.)*2.7;p+=vec2(cos(g),sin(g))*ds*uLen;}
    vec2 T=vec2(cos(g),sin(g)),N=vec2(-T.y,T.x);
    float w=uWv*(.22+.86*sin(min(1.,s*1.06+.06)*PI*.70))*(1.+.09*sin(s*31.+uT*.5+m));
    float rf=pow(abs(x),2.2);float ru=s*33.+m*3.+uT*.6+1.5*sin(s*11.+m);p+=N*x*w+N*rf*sign(x)*w*(.115*sin(ru)+.05*sin(ru*2.3+1.))+T*rf*w*.05*cos(ru);
    vec2 c=squeeze(b,.7,s*1.0);p*=1.-.24*c.x*(1.-.35*s);
    q=vec4(s,x,w,m);gl_Position=vec4(toClip(eye(vec3(p,-.02-.22*s+rf*.04*sin(ru))).xy),0,1);
  }`;
  const VEIL_F = HEAD + NOISE + `in vec4 q;out vec4 o;uniform float uA,uLen,uT,uRow;
  void main(){
    float s=q.x,x=q.y,w=q.z,ax=abs(x),d=(1.-ax)*w,aa=fwidth(d);
    float L=.030+.040*smoothstep(.55,.0,ax)+.055*pow(ax,3.);
    L+=.085*exp(-pow(ax/.17,2.))*(.7+.6*vn(vec2(s*22.,q.w*7.)));                                   // central canal
    float br=abs(fract(s*8.+.9*ax+q.w*.37)-.5)*2.;L+=.060*smoothstep(.13,.03,abs(br-.5)*.5+.02)*smoothstep(.05,.2,ax)*smoothstep(.95,.7,ax);
    L+=.050*pow(.5+.5*sin(s*330.+3.*sin(x*4.)+q.w),5.)*smoothstep(.25,1.,ax);                      // pleats
    L+=.13*smoothstep(aa*1.5,0.,abs(d-aa*1.1));                                                     // folded edge
    float n=uLen*92.,c=(fract(s*n)-.5)/92.;L+=.42*smoothstep(.0030+aa,.0012,length(vec2(c,d-.0080)));   // row of beads
    float t=smoothstep(.90,.93,s);float hair=pow(.5+.5*sin(x*58.+q.w*9.),4.);L=mix(L,hair*.55*smoothstep(1.,.93,s-.02*sin(x*23.)),t);
    L*=smoothstep(.02,.20,s)*(1.-.35*smoothstep(.45,1.,s))*uA;o=vec4(L,L*uRow,0.,0.);
  }`;

  /* free segments given in body coordinates: discharge, traced canals */
  const SEG_V = HEAD + NOISE + BODY + `layout(location=0)in vec4 a;layout(location=1)in vec4 b;out vec4 d;flat out float cl;
  uniform float uA,uWid,uGrow,uHead;uniform int uTrace;
  void main(){
    int k=gl_VertexID%6;vec2 v=k==0?vec2(0,-1):k==1?vec2(1,-1):k==2?vec2(0,1):k==3?vec2(0,1):k==4?vec2(1,-1):vec2(1,1);
    vec3 e0=eye(body(a.xy,0.,0.)),e1=eye(body(a.zw,0.,0.));vec2 t=(e1.xy-e0.xy)*uPx;float l=length(t);t/=max(l,1e-4);vec2 n=vec2(-t.y,t.x);
    float on=uTrace==1?smoothstep(0.,.012,uGrow-b.x):smoothstep(0.,.02,uHead-b.x);
    float hd=uTrace==1?exp(-pow((uGrow-b.x)/.012,2.)):exp(-pow((uHead-b.x)/.05,2.));
    float px=max(uWid*b.y*uPx,.0)*.5+(uTrace==1?hd*1.2:0.),h=max(px,.6);
    vec2 c=mix(e0.xy,e1.xy,v.x)*uPx+n*v.y*(h+1.)+t*(v.x*2.-1.)*.35;
    d=vec4(v.y*(h+1.),h,on*uA*(px<.6?px/.6:1.)*(1.+1.5*hd),length(mix(a.xy,a.zw,v.x)));cl=b.z;
    gl_Position=on<.01?vec4(9,9,9,1):vec4((c+uPan)/(uRes*.5),0,1);
  }`;
  const SEG_F = HEAD + `in vec4 d;flat in float cl;out vec4 o;uniform int uTrace;
  void main(){float c=clamp(d.y+.5-abs(d.x),0.,1.)*d.z;if(uTrace==0){o=vec4(c,c*clamp(d.w,0.,1.),0,0);return;}
    vec3 k=cl<.5?vec3(.86,.13,.17):cl<1.5?vec3(.22,.33,.78):cl<2.5?vec3(.42,.70,.20):vec3(.96,.86,.13);o=vec4(k,min(c,1.));}`;

  /* particle velocimetry: one arrow per interrogation window */
  const PIV_V = HEAD + BODY + `out vec4 d;out vec3 k;uniform float uA,uStep,uCols,uN;
  vec3 jet(float x){vec3 c=mix(vec3(.13,.22,.95),vec3(.10,.74,.98),smoothstep(.0,.25,x));c=mix(c,vec3(.20,.95,.38),smoothstep(.22,.45,x));c=mix(c,vec3(1.,.92,.15),smoothstep(.45,.66,x));c=mix(c,vec3(1.,.50,.08),smoothstep(.66,.82,x));return mix(c,vec3(.96,.13,.08),smoothstep(.82,1.,x));}
  void main(){
    float i=float(gl_InstanceID);vec2 g=vec2(mod(i,uCols),floor(i/uCols)),p=(g-vec2(uCols,ceil(uN/uCols))*.5+.5)*uStep,v=flow(p);
    float m=length(v),sp=clamp(m/1.25,0.,1.);vec2 t=v/max(m,1e-4),n=vec2(-t.y,t.x);float L=uStep*(.10+1.55*sp);
    int s=gl_VertexID/6,q=gl_VertexID%6;vec2 c=q==0?vec2(0,-1):q==1?vec2(1,-1):q==2?vec2(0,1):q==3?vec2(0,1):q==4?vec2(1,-1):vec2(1,1);
    vec2 A=p-t*L*.5,B=p+t*L*.5;float hl=L*.30;if(s==1)A=B-t*hl+n*hl*.55;if(s==2)A=B-t*hl-n*hl*.55;
    vec2 e=(B-A)*uPx;float l=length(e);e/=max(l,1e-4);vec2 nn=vec2(-e.y,e.x);float h=.8+1.1*sp;
    vec2 P=mix(A,B,c.x)*uPx+nn*c.y*(h+1.);d=vec4(c.y*(h+1.),h,uA*smoothstep(.03,.12,sp)*(.45+.55*smoothstep(.02,.3,sp)),0.);
    k=jet(sp)*.94;
    gl_Position=vec4((P+uPan)/(uRes*.5),0,1);
  }`;
  const PIV_F = HEAD + `in vec4 d;in vec3 k;out vec4 o;void main(){o=vec4(k,clamp(d.y+.5-abs(d.x),0.,1.)*d.z);}`;

  const FEED = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uP,uN;uniform float uDecay,uGrow,uSpin;uniform vec2 uC;uniform float uAsp;
  void main(){vec2 q=v-uC;q.x*=uAsp;q=mat2(cos(uSpin),sin(uSpin),-sin(uSpin),cos(uSpin))*q*uGrow;q.x/=uAsp;vec4 a=texture(uP,q+uC)*uDecay,b=texture(uN,v);o=a.r>b.r?a:b;o.b=max(a.b*.96,b.b);o.a=1.;}`;
  const BLUR = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uS;uniform vec2 uD;void main(){vec4 s=texture(uS,v)*.1964825;s+=(texture(uS,v+uD*1.4117647)+texture(uS,v-uD*1.4117647))*.2969069;s+=(texture(uS,v+uD*3.2941176)+texture(uS,v-uD*3.2941176))*.0944703;s+=(texture(uS,v+uD*5.1764706)+texture(uS,v-uD*5.1764706))*.0103813;o=s;}`;
  const FINAL = HEAD + `in vec2 v;out vec4 o;uniform sampler2D uA,uTr,uB;uniform float uTrail,uGlow,uFocus;
  void main(){
    vec4 a=texture(uA,v),t=texture(uTr,v),b=texture(uB,v);vec3 s=mix(b.rgb*1.15,a.rgb+max(t.rgb-a.rgb,0.)*uTrail,uFocus)+b.rgb*uGlow;
    float L=s.r;L=L/(1.+L*.16)*1.12;float y=sqrt(clamp(L,0.,1.));y=max(y-.035,0.)*1.036;y=mix(y,y*y*(3.-2.*y),.45)*1.08;float w=s.b;w=w/(1.+w*.3);
    o=vec4(clamp(y+w*.42,0.,1.),clamp(a.a,0.,1.),0.,1.);
  }`;

  function start(gl, opt, saved) {
    opt = opt || {};
    let hf = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const small = Math.min(screen.width, screen.height) < 700, FS = opt.field || (small ? 1024 : 2048), NR = 128, NC = 36, ZOOM = .80;
    const jobs = [];
    function sh(type, src) { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; }
    function prog(v, f) { const o = { p: gl.createProgram(), u: {} }, a = sh(gl.VERTEX_SHADER, v), b = sh(gl.FRAGMENT_SHADER, f); gl.attachShader(o.p, a); gl.attachShader(o.p, b); gl.linkProgram(o.p); jobs.push([o, a, b]); return o; }
    const P = { compose: prog(QUAD, window.JellyCompose), surf: prog(SURF_V, SURF_F), dot: prog(DOT_V, DOT_F), veil: prog(VEIL_V, VEIL_F), seg: prog(SEG_V, SEG_F), piv: prog(PIV_V, PIV_F), feed: prog(QUAD, FEED), blur: prog(QUAD, BLUR), final: prog(QUAD, FINAL) };
    for (let i = 0; i < 6; i++) P['line' + i] = prog(LINE_V(i), LINE_F);
    jobs.forEach(([o, a, b]) => { if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) throw new Error([gl.getProgramInfoLog(o.p), gl.getShaderInfoLog(a), gl.getShaderInfoLog(b)].join('\n')); const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(o.p, i).name; o.u[k.replace('[0]', '')] = gl.getUniformLocation(o.p, k); } });
    const empty = gl.createVertexArray();
    function buf(data, size) { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0); return { v, b, n: data.length / size }; }
    // disc meshes (full and lite)
    const makeDisc = (nu, na) => { const a = []; for (let i = 0; i < nu; i++) for (let j = 0; j < na; j++) { const u0 = i / nu * 1.002, u1 = (i + 1) / nu * 1.002, t0 = j / na * TAU, t1 = (j + 1) / na * TAU, q = (u, t) => [Math.cos(t) * u, Math.sin(t) * u]; const A = q(u0, t0), B = q(u1, t0), C = q(u0, t1), D = q(u1, t1); a.push(...A, ...B, ...C, ...C, ...B, ...D); } return buf(new Float32Array(a), 2); };
    const disc = makeDisc(44, 256), discLite = makeDisc(24, 128);
    const strip = n => { const a = []; for (let j = 0; j <= n; j++) a.push(j / n, -1, j / n, 1); return buf(new Float32Array(a), 2); };
    const makeFilm = (J, K) => { const a = []; for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const s0 = j / J, s1 = (j + 1) / J, x0 = k / K * 2 - 1, x1 = (k + 1) / K * 2 - 1; a.push(s0, x0, s1, x0, s0, x1, s0, x1, s1, x0, s1, x1); } return buf(new Float32Array(a), 2); };
    const film = makeFilm(150, 12), filmLite = makeFilm(75, 6);
    const S = { ray: strip(120), rayLite: strip(64), ring: strip(small ? 420 : 720), ringLite: strip(280), tent: strip(56), tentLite: strip(28), rib: strip(6), seg: strip(1) };
    let dots = null;

    function tex(w, h, int, fmt, type, data, filt, mip) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, type, data); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
    function target(w, h) { const t = hf ? tex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR) : tex(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); if (hf && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { hf = null; gl.deleteTexture(t); gl.deleteFramebuffer(f); return target(w, h); } gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f, w, h, free() { gl.deleteTexture(t); gl.deleteFramebuffer(f); } }; }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    function apply(p, set, unit) { for (const k in set) { const l = p.u[k]; if (l === undefined) continue; const v = set[k]; if (v instanceof WebGLTexture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); } else if (typeof v === 'number') (k === 'uKind' || k === 'uTrace') ? gl.uniform1i(l, v) : gl.uniform1f(l, v); else if (v.length === 2) gl.uniform2fv(l, v); else gl.uniform4fv(l, v); } return unit; }
    function use(p, base, extra) { gl.useProgram(p.p); const unit = apply(p, base, 0); if (extra) apply(p, extra, unit); }
    function full(p, set, dst, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.bindVertexArray(empty); use(p, set); gl.drawArrays(gl.TRIANGLES, 0, 3); }

    // fields are built asynchronously off-thread when possible and kept; sync build() serves immediate first-use fallback
    const field = Fields.draw.map(() => null), seeds = saved && saved.seeds ? saved.seeds.slice() : Fields.draw.map(() => 3), baking = Fields.draw.map(() => 0);
    let disposed = false;
    function upload(k, c, seed) {
      if (disposed || gl.isContextLost()) { if (c && typeof c.close === 'function') c.close(); return null; }
      const src = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, src); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
      if (c && typeof c.close === 'function') c.close();
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const t = tex(FS, FS, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR, true), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      full(P.compose, { uC: src, uKind: k, uSeed: seed * 7.3 + k }, f, FS, FS); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); gl.deleteFramebuffer(f); gl.deleteTexture(src);
      if (field[k]) gl.deleteTexture(field[k]); field[k] = t; return t;
    }
    function build(k) { baking[k]++; return upload(k, Fields.draw[k](FS, seeds[k]), seeds[k]); }
    function prepare(k) {
      if (disposed || field[k]) return Promise.resolve(field[k]);
      const seed = seeds[k], gen = ++baking[k];
      if (!Fields.bakeAsync) return Promise.resolve(build(k));
      return Fields.bakeAsync(k, FS, seed).then(img => {
        if (disposed || baking[k] !== gen || seeds[k] !== seed) { if (img && typeof img.close === 'function') img.close(); return field[k]; }
        return upload(k, img, seed);
      });
    }
    function reseed(k, v) {
      const old = seeds[k]; seeds[k] = v;
      if (old !== v && !seeds.includes(old) && Fields.evict) Fields.evict(old);
      if (disposed) return Promise.resolve(null);
      if (!Fields.bakeAsync) return Promise.resolve(build(k));
      const gen = ++baking[k];
      return Fields.bakeAsync(k, FS, v).then(img => {
        if (disposed || baking[k] !== gen || seeds[k] !== v) { if (img && typeof img.close === 'function') img.close(); return field[k]; }
        return upload(k, img, v);
      });
    }
    const get = k => field[k] || build(k);

    let W = 0, H = 0, T = null, q = 1;
    function resize(w, h) {
      if (w === W && h === H) return; W = w; H = h;
      if (T) Object.values(T).forEach(t => t.free());
      const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1), qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
      T = { acc: target(w, h), f0: target(hw, hh), f1: target(hw, hh), b0: target(qw, qh), b1: target(qw, qh) };
      // square lattice over the whole frame, paired with the spiral through a shared space-filling order
      const px = .5 * Math.min(w, h) * .86 * ZOOM, ax = w / 2 / px * 1.02, ay = h / 2 / px * 1.02, gap = Math.sqrt(4 * ax * ay / ND), nx = Math.ceil(2 * ax / gap), ny = Math.floor(ND / nx), pts = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push([(i - nx / 2 + .5) * gap, (j - ny / 2 + .5) * gap]);
      while (pts.length < ND) pts.push([99, 99]);
      const key = (x, y) => { let d = 0, X = Math.max(0, Math.min(1023, (x * .5 + .5) * 1023 | 0)), Y = Math.max(0, Math.min(1023, (y * .5 + .5) * 1023 | 0)); for (let s = 512; s > 0; s >>= 1) { const rx = (X & s) > 0 ? 1 : 0, ry = (Y & s) > 0 ? 1 : 0; d += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { X = 1023 - X; Y = 1023 - Y; } const t = X; X = Y; Y = t; } } return d; };
      const A = pts.map(p => [p, key(p[0] / ax, p[1] / ay)]).sort((a, b) => a[1] - b[1]);
      const B = []; for (let i = 0; i < ND; i++) { const r = Math.sqrt((i + .5) / ND), t = i * GOLD; B.push([i, key(Math.cos(t) * r, Math.sin(t) * r)]); } B.sort((a, b) => a[1] - b[1]);
      const arr = new Float32Array(ND * 3); for (let i = 0; i < ND; i++) { arr[i * 3] = B[i][0]; arr[i * 3 + 1] = A[i][0][0]; arr[i * 3 + 2] = A[i][0][1]; }
      if (dots) { gl.deleteBuffer(dots.b); gl.deleteVertexArray(dots.v); } dots = buf(arr, 3); dots.gap = gap; dots.ax = ax; dots.ay = ay;
    }

    /* per-species anatomy outside the disc */
    const LIMB = [
      { n: 152, len: .34, amp: .20, wid: .0016, knob: 0, bead: 0, a: .42, veil: [.98, .105, .0], row: .5 },
      { n: 114, len: .085, amp: .45, wid: .0026, knob: .0050, bead: 0, a: .66, clust: 38 },
      { n: 120, len: .028, amp: .20, wid: .0040, knob: .0078, bead: 0, a: .85, veil: [.86, .125, 1], row: .62 },
      { n: 19, len: .62, amp: .26, wid: .0024, knob: 0, bead: .0026, a: .48 },
      { n: 16, len: .74, amp: .15, wid: .0052, knob: 0, bead: .0040, a: .90, arms: 1 },
      { n: 96, len: .055, amp: .30, wid: .0024, knob: .0046, bead: 0, a: .55 }];

    // segment buffers: per instance (x0,y0,x1,y1) and (birth, width, class, -)
    function segs() { const v = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); } return { v, b, n: 0, set(a) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW); this.n = a.length / 8; } }; }
    const trace = segs(), bolt = segs(); let traceSeed = -1;
    const xy = (u, a) => [Math.cos(a) * u, Math.sin(a) * u];
    function traceNet(seed) {
      if (traceSeed === seed) return; traceSeed = seed; const out = [];
      Fields.traced(seed).forEach(l => { const n = l.p.length - 1; for (let i = 0; i < n; i++) { const A = xy(l.p[i][0], l.p[i][1]), B = xy(l.p[i + 1][0], l.p[i + 1][1]), deep = 1 - l.p[i][0]; out.push(A[0], A[1], B[0], B[1], l.cls === 0 ? deep * .5 : l.cls === 1 ? .10 + deep * .75 : l.t + .22 * i / n, l.cls === 0 ? 1.35 : 1, l.cls, 0); } });
      trace.set(new Float32Array(out));
    }
    /* a discharge runs from the centre along real canal paths to the rim */
    function strike(seed, angle, forks, jag) {
      const net = Fields.net(seed), out = [], rnd = Math.random, leaves = net.branches.filter(b => b.cls > 0);
      const near = leaves.map(b => [Math.abs(((b.pts[0][1] - angle + Math.PI * 7) % TAU) - Math.PI), b]).sort((a, b) => a[0] - b[0]);
      for (let f = 0; f < forks; f++) {
        let b = near[Math.min(near.length - 1, f === 0 ? 0 : 1 + (rnd() * 14) | 0)][1], u = 1.0, pts = [], guard = 0;
        while (b && guard++ < 12) { for (const p of b.pts) if (p[0] <= u) { pts.push([p[0], p[1]]); } u = b.end; b = b.host; if (!b) break; }
        const last = pts[pts.length - 1]; for (let q = 1; q < 14; q++) pts.push([last[0] * (1 - q / 14), last[1]]);
        pts.reverse(); let prev = null; for (let i = 0; i < pts.length; i += 4) { const p = pts[i], e = jag * (.4 + p[0]), c = xy(p[0], p[1]); c[0] += (rnd() - .5) * e; c[1] += (rnd() - .5) * e; if (prev) out.push(prev[0], prev[1], c[0], c[1], p[0], f ? .55 : 1.25, 0, 0); prev = c; if (rnd() < .10 && p[0] > .15) { let q = c.slice(), d = Math.atan2(c[1], c[0]) + (rnd() - .5) * 1.9; for (let k = 0; k < 5; k++) { const n = [q[0] + Math.cos(d) * .022, q[1] + Math.sin(d) * .022]; d += (rnd() - .5) * 1.1; if (Math.hypot(n[0], n[1]) > 1) break; out.push(q[0], q[1], n[0], n[1], p[0] + k * .01, .38, 0, 0); q = n; } } }
      }
      bolt.set(new Float32Array(out));
    }

    let lite = saved && saved.lite !== undefined ? saved.lite : small;
    const resArr = [0, 0], cArr = [0, 0], dArr = [0, 0], webFibs = [[21, 1], [34, 1], [55, .8]], limbPairs = [[0, 0], [0, 0]];
    const common = { uPulse: null, uLag: 0, uTwist: 0, uT: 0, uFlowT: 0, uIdle: 0, uRes: resArr, uTilt: null, uPan: null, uPx: 0, uFA: null, uFB: null, uFront: -1, uSq: 0, uFlesh: 0, uAlarm: 0, uStep19: 0, uDim: 1, uNoise: 0 };
    const uWater = { uN: 0, uCols: 0, uStep: 0, uWid: .0011, uA: 0 };
    const uArms = { uN: 1400, uLen: 0, uWid: .0010, uA: 0 };
    const uTent = { uN: 0, uLen: 0, uAmp: 0, uWid: 0, uKnob: 0, uBead: 0, uClust: 0, uA: 0 };
    const uVeil = { uLen: 0, uWv: 0, uHook: 0, uRow: 0, uA: 0 };
    const uSurf = { uA: 0, uGloss: 0, uFlow: 0, uEdge: 0, uEdgeW: 0 };
    const uRing = { uN: NC, uA: 0, uRelief: 1, uFlow: 0 };
    const uRay = { uN: NR, uA: 0, uRelief: 1, uFlow: 0 };
    const uWeb = { uN: 1300, uFib: 21, uDiv: 0, uA: 0, uRelief: 1, uFlow: 0 };
    const uDot = { uN: ND, uLay: 0, uDiv: 0, uA: 0, uGap: 0, uFlow: 0, uGain: 1.25 };
    const uBolt = { uTrace: 0, uA: 0, uWid: .0042, uHead: 0 };
    const uFeed = { uP: null, uN: null, uDecay: 0, uGrow: 0, uSpin: 0, uC: cArr, uAsp: 1 };
    const uBlur = { uS: null, uD: dArr };
    const uFinal = { uA: null, uTr: null, uB: null, uTrail: 0, uGlow: 0, uFocus: 1 };
    const uPiv = { uA: 0, uStep: 0, uCols: 0, uN: 0 };
    const uTrace = { uTrace: 1, uA: 0, uWid: .0125, uGrow: 0 };
    function go(p, g, set, mode, inst) { use(p, common, set); gl.bindVertexArray(g.v); inst ? gl.drawArraysInstanced(mode, 0, g.n, inst) : gl.drawArrays(mode, 0, g.n); }
    function light(s, out) {
      if (disposed || gl.isContextLost()) return;
      const px = .5 * Math.min(W, H) * .86 * s.zoom, fa = get(s.a), fb = s.front < 0 || s.b === s.a ? fa : get(s.b);
      resArr[0] = W; resArr[1] = H;
      common.uPulse = s.pulses; common.uLag = s.lag; common.uTwist = s.twist; common.uT = s.t; common.uFlowT = s.flowT !== undefined ? s.flowT : s.t; common.uIdle = s.idle;
      common.uTilt = s.tilt; common.uPan = s.pan; common.uPx = px; common.uFA = fa; common.uFB = fb; common.uFront = s.front;
      common.uSq = s.sq; common.uFlesh = s.flesh; common.uAlarm = s.alarm; common.uStep19 = s.step19; common.uDim = s.dim; common.uNoise = s.noise;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.acc.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
      const TS = gl.TRIANGLE_STRIP;
      if (s.water > .004) { const st = dots.gap * (lite ? 2.1 : 1.55) / Math.min(1, s.zoom), cols = Math.ceil(2 * dots.ax / s.zoom / st) + 1 | 1, rows = Math.ceil(2 * dots.ay / s.zoom / st) + 1 | 1; uWater.uN = cols * rows; uWater.uCols = cols; uWater.uStep = st; uWater.uA = s.water; go(P.line4, S.seg, uWater, TS, cols * rows); }
      limbPairs[0][0] = s.a; limbPairs[0][1] = 1 - s.mix; limbPairs[1][0] = s.b; limbPairs[1][1] = s.mix;
      for (let idx = 0; idx < 2; idx++) {
        const e = limbPairs[idx], l = LIMB[e[0]], w = e[1] * s.limbs; if (w < .004) continue;
        const g = .25 + .75 * e[1], nl = lite ? (l.clust ? Math.round(l.n * 2 / 3) : l.n >= 64 ? l.n >> 1 : l.n) : l.n;
        if (l.arms) { const na = lite ? 720 : 1400; uArms.uN = na; uArms.uLen = 1.42 * g; uArms.uWid = lite ? .0014 : .0010; uArms.uA = w * .8; go(P.line3, S.rib, uArms, TS, na); }
        uTent.uN = nl; uTent.uLen = l.len * g; uTent.uAmp = l.amp; uTent.uWid = l.wid; uTent.uKnob = l.knob; uTent.uBead = l.bead; uTent.uClust = l.clust || 0; uTent.uA = w * l.a * (nl < l.n ? 1.35 : 1);
        go(P.line2, lite ? S.tentLite : S.tent, uTent, TS, nl);
        if (l.veil && s.veil > .004) { uVeil.uLen = l.veil[0] * g; uVeil.uWv = l.veil[1]; uVeil.uHook = l.veil[2]; uVeil.uRow = l.row; uVeil.uA = e[1] * s.veil; go(P.veil, lite ? filmLite : film, uVeil, gl.TRIANGLES, 4); }
      }
      uSurf.uA = s.surf; uSurf.uGloss = s.gloss; uSurf.uFlow = s.flow; uSurf.uEdge = s.edge; uSurf.uEdgeW = s.edgeW;
      go(P.surf, lite ? discLite : disc, uSurf, gl.TRIANGLES);
      if (s.rings > .004) { const nc = lite ? 24 : NC; uRing.uN = nc; uRing.uA = s.rings; uRing.uRelief = s.relief; uRing.uFlow = s.flow; go(P.line1, lite ? S.ringLite : S.ring, uRing, TS, nc); }
      if (s.rays > .004) { const nr = lite ? 80 : NR; uRay.uN = nr; uRay.uA = s.rays; uRay.uRelief = s.relief; uRay.uFlow = s.flow; go(P.line0, lite ? S.rayLite : S.ray, uRay, TS, nr); }
      if (s.web > .004) { const nw = lite ? 720 : 1300; uWeb.uN = nw; uWeb.uDiv = s.div * ND / nw; uWeb.uRelief = s.relief; uWeb.uFlow = s.flow; for (let i = 0; i < 3; i++) { uWeb.uFib = webFibs[i][0]; uWeb.uA = s.web * webFibs[i][1]; go(P.line5, S.seg, uWeb, TS, nw); } }
      if (s.dots > .004) { uDot.uN = mixN(s.lay); uDot.uLay = s.lay; uDot.uDiv = s.div; uDot.uA = s.dots; uDot.uGap = dots.gap; uDot.uFlow = s.flow; go(P.dot, dots, uDot, gl.POINTS); }
      if (s.bolt > .01 && bolt.n) { uBolt.uA = s.bolt; uBolt.uHead = s.head; use(P.seg, common, uBolt); gl.bindVertexArray(bolt.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, bolt.n); }
      gl.disable(gl.BLEND);
      cArr[0] = .5 + s.pan[0] / W; cArr[1] = .5 + s.pan[1] / H;
      uFeed.uP = T.f0.t; uFeed.uN = T.acc.t; uFeed.uDecay = s.cut ? 0 : Math.exp(-s.dt / s.tail); uFeed.uGrow = Math.exp(-s.dt * s.grow); uFeed.uSpin = s.dt * s.spin; uFeed.uAsp = W / H;
      full(P.feed, uFeed, T.f1.f, T.f1.w, T.f1.h);
      const k = T.f0; T.f0 = T.f1; T.f1 = k;
      uBlur.uS = T.acc.t; dArr[0] = 1.6 / T.b0.w; dArr[1] = 0; full(P.blur, uBlur, T.b0.f, T.b0.w, T.b0.h);
      uBlur.uS = T.b0.t; dArr[0] = 0; dArr[1] = 1.6 / T.b0.h; full(P.blur, uBlur, T.b1.f, T.b1.w, T.b1.h);
      uBlur.uS = T.b1.t; dArr[0] = 3.6 / T.b0.w; dArr[1] = 0; full(P.blur, uBlur, T.b0.f, T.b0.w, T.b0.h);
      uBlur.uS = T.b0.t; dArr[0] = 0; dArr[1] = 3.6 / T.b0.h; full(P.blur, uBlur, T.b1.f, T.b1.w, T.b1.h);
      uFinal.uA = T.acc.t; uFinal.uTr = T.f0.t; uFinal.uB = T.b1.t; uFinal.uTrail = s.trail; uFinal.uGlow = s.glow; uFinal.uFocus = s.focus === undefined ? 1 : s.focus;
      full(P.final, uFinal, out.f, W, H);
    }
    /* measured lines and arrows, printed in ink on top of the paper */
    function ink(s) {
      if (disposed || gl.isContextLost()) return;
      if (s.piv > .01) { const st = (lite ? .165 : .125) / Math.min(1, s.zoom), cols = Math.ceil(2 * dots.ax / s.zoom / st) | 1, rows = Math.ceil(2 * dots.ay / s.zoom / st) | 1; uPiv.uA = s.piv; uPiv.uStep = st; uPiv.uCols = cols; uPiv.uN = cols * rows; use(P.piv, common, uPiv); gl.bindVertexArray(empty); gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, cols * rows); }
      if (s.trace > .01) { traceNet(seeds[2]); uTrace.uA = s.trace; uTrace.uGrow = s.grown; use(P.seg, common, uTrace); gl.bindVertexArray(trace.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, trace.n); }
    }
    return { light, ink, resize, get, prepare, dispose() { disposed = true; }, set lite(v) { lite = v; }, get lite() { return lite; }, strike(angle, forks, jag) { if (!disposed && !gl.isContextLost()) strike(seeds[0], angle, forks, jag); }, reseed, seeds, NP, ND, float: !!hf };
  }
  const api = { start, morph, mixN, NP, ND, RIM };
  if (typeof window !== 'undefined') window.Jelly = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
