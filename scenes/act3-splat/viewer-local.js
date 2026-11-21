(()=>{var Go=(s,t)=>{if(!s.getShaderParameter(t,s.COMPILE_STATUS)){let e=s.getShaderInfoLog(t)||"";throw new Error("shader compile: "+e)}};function io(s){let t=s.getContext("webgl2",{antialias:!1,alpha:!1,depth:!0,stencil:!1,dither:!1,desynchronized:!0,powerPreference:"high-performance",preserveDrawingBuffer:!1});if(!t)throw new Error("WebGL2 \u4E0D\u53EF\u7528");let e={colorFloat:!!t.getExtension("EXT_color_buffer_float"),colorHalf:!!t.getExtension("EXT_color_buffer_half_float"),floatBlend:!!t.getExtension("EXT_float_blend"),pointSize:t.getParameter(t.ALIASED_POINT_SIZE_RANGE),maxTex:t.getParameter(t.MAX_TEXTURE_SIZE)};return e.hdr=e.colorFloat||e.colorHalf,{gl:t,caps:e}}function oo(s,t,e){let o=s.createShader(t);return s.shaderSource(o,e),s.compileShader(o),Go(s,o),o}function et(s,t,e){let o=s.createProgram();if(s.attachShader(o,oo(s,s.VERTEX_SHADER,t)),s.attachShader(o,oo(s,s.FRAGMENT_SHADER,e)),s.linkProgram(o),!s.getProgramParameter(o,s.LINK_STATUS))throw new Error("program link: "+(s.getProgramInfoLog(o)||""));return o}function ot(s,t,e){let o={};for(let i of e)o[i]=s.getUniformLocation(t,i);return o}function ro(s){let t=s.createVertexArray(),e=s.createBuffer();s.bindVertexArray(t),s.bindBuffer(s.ARRAY_BUFFER,e);let o=new Float32Array([-1,-1,0,0,3,-1,2,0,-1,3,0,2]);return s.bufferData(s.ARRAY_BUFFER,o,s.STATIC_DRAW),s.enableVertexAttribArray(0),s.vertexAttribPointer(0,2,s.FLOAT,!1,16,0),s.enableVertexAttribArray(1),s.vertexAttribPointer(1,2,s.FLOAT,!1,16,8),s.bindVertexArray(null),t}function pt(s,t){s.bindVertexArray(t),s.drawArrays(s.TRIANGLES,0,3),s.bindVertexArray(null)}var so=s=>s.LINEAR,nt=class{constructor(t,e,o,i={}){this.gl=t,this.hdr=!!i.hdr,this.hasDepth=!!i.depth,this.fb=t.createFramebuffer(),this.tex=t.createTexture(),this.depthTex=null,this.w=0,this.h=0,this.resize(e,o)}resize(t,e){let o=this.gl;t=Math.max(1,Math.floor(t)),e=Math.max(1,Math.floor(e)),!(t===this.w&&e===this.h)&&(this.w=t,this.h=e,o.bindTexture(o.TEXTURE_2D,this.tex),o.texImage2D(o.TEXTURE_2D,0,this.hdr?o.RGBA16F:o.RGBA8,t,e,0,o.RGBA,this.hdr?o.HALF_FLOAT:o.UNSIGNED_BYTE,null),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,so(o)),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,so(o)),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE),this.hasDepth&&(this.depthTex||(this.depthTex=o.createTexture()),o.bindTexture(o.TEXTURE_2D,this.depthTex),o.texImage2D(o.TEXTURE_2D,0,o.DEPTH_COMPONENT24,t,e,0,o.DEPTH_COMPONENT,o.UNSIGNED_INT,null),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,o.NEAREST),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,o.NEAREST),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE)),o.bindFramebuffer(o.FRAMEBUFFER,this.fb),o.framebufferTexture2D(o.FRAMEBUFFER,o.COLOR_ATTACHMENT0,o.TEXTURE_2D,this.tex,0),this.hasDepth&&o.framebufferTexture2D(o.FRAMEBUFFER,o.DEPTH_ATTACHMENT,o.TEXTURE_2D,this.depthTex,0),o.bindFramebuffer(o.FRAMEBUFFER,null),o.bindTexture(o.TEXTURE_2D,null))}bind(){let t=this.gl;t.bindFramebuffer(t.FRAMEBUFFER,this.fb),t.viewport(0,0,this.w,this.h)}dispose(){let t=this.gl;t.deleteFramebuffer(this.fb),t.deleteTexture(this.tex),this.depthTex&&t.deleteTexture(this.depthTex)}};function _t(s){s.bindFramebuffer(s.FRAMEBUFFER,null)}var Jt=Math.PI/180,no=[0,1,0],ao=(s,t)=>[s[1]*t[2]-s[2]*t[1],s[2]*t[0]-s[0]*t[2],s[0]*t[1]-s[1]*t[0]],te=s=>{let t=Math.hypot(s[0],s[1],s[2])||1;return[s[0]/t,s[1]/t,s[2]/t]};function Vo(s,t){let e=s*Jt,o=t*Jt;return te([Math.sin(e)*Math.cos(o),Math.sin(o),Math.cos(e)*Math.cos(o)])}function Lt(s){let t=s*Jt;return te([Math.sin(t),0,Math.cos(t)])}var St=class{constructor(){this.pos=[0,0,0],this.yaw=0,this.pitch=0,this.fov=45,this.up=no}set({pos:t,yaw:e,pitch:o,fov:i}){return t&&(this.pos=t.slice()),e!==void 0&&(this.yaw=e),o!==void 0&&(this.pitch=o),i!==void 0&&(this.fov=i),this}basis(){let t=Vo(this.yaw,this.pitch),e=te(ao(t,no)),o=te(ao(e,t));return{right:e,up:o,fwd:t}}focal(t){return t*.5/Math.tan(this.fov*Jt/2)}project(t,e,o){let{right:i,up:n,fwd:r}=this.basis(),a=[t[0]-this.pos[0],t[1]-this.pos[1],t[2]-this.pos[2]],c=a[0]*r[0]+a[1]*r[1]+a[2]*r[2],h=this.focal(o),u=(a[0]*i[0]+a[1]*i[1]+a[2]*i[2])*h/c,l=(a[0]*n[0]+a[1]*n[1]+a[2]*n[2])*h/c;return{x:e*.5+u,y:o*.5-l,z:c,behind:c<=.02}}projectCSS(t,e,o){return this.project(t,e,o)}eyeTransition(t,e,o){if(!(e>.01)){this.pos[1]=t+e;return}let i=.6,n=.35,r=Math.min(1,Math.max(0,o/i)),a=1-Math.pow(1-r,3),c=n+(e-n)*a;r<.35&&(c-=Math.sin(r/.35*Math.PI)*.015),this.pos[1]=t+c}};var Ot=new URLSearchParams(location.search),Ce=(s,t=null)=>Ot.has(s)?Ot.get(s):t,E=(s,t)=>{let e=Ot.get(s);return e===null||e===""||Number.isNaN(+e)?t:+e},Yo=new Set(["0","false","off","no"]),j=(s,t)=>Ot.has(s)?!Yo.has(String(Ot.get(s)).toLowerCase()):t,ut={pos:[-.612,-.026,2.793],yaw:176.9,pitch:.9},X={forward:E("cam",E("forward",2)),sidewalk:E("sidewalk",.32),eyeH:E("eyeh",0),yawOffset:E("dyaw",14),pitch:E("pitch",.9),entryPitch:E("entryPitch",-15),fov:E("fov",37),parallaxYaw:E("parYaw",1.4),parallaxPitch:E("parPitch",1)},vt={dist:E("phoneDist",.3),low:E("phoneLow",-.02),tilt:E("phoneTilt",.14),style:Ce("phoneStyle","shaded"),dim:E("phoneDim",1),density:E("phoneDensity",1),rimSize:E("rimSize",1),rimGain:E("rimGain",1)},co={grade:j("photoGrade",!0)},ht={grade:Ce("grade","pale"),exposure:E("exposure",1.045),lift:E("lift",.009),warmWhite:[.95,.925,.9],contrast:E("contrast",.965),wb:j("wb",!0),green:j("green",!1),wbGain:[1.02,1,.97],shoulder:E("shoulder",.815),saturation:E("sat",.92),warmTint:[.022,.008,-.006],curve:E("curve",.195),grain:E("grain",.02),vignette:E("vig",.28),nearContrast:E("nearContrast",.135),nearSat:E("nearSat",.1),fogOn:j("fog",!0),fogDist:E("fogDist",32),fogMax:E("fogMax",.38),fogColor:[.68,.635,.558],raysOn:j("rays",!0),rayAmount:E("rayAmt",.87)},K={scale:E("scale",1),dprMax:Math.min(window.devicePixelRatio||1,E("dprMax",1.5)),dofOn:j("dof",!0),dofStrength:E("dofStrength",.02),dofMaxCoc:E("dofMaxCoc",.029),postOn:j("post",!0),sceneOn:j("scene",!0),phoneOn:j("phone",!0),screenOn:j("screen",!0),bloomOn:j("bloom",!0),bloomStrength:E("bloomStrength",.24),bloomThreshold:E("bloomThr",.84),crystalOn:j("crystal",!0),refrPx:E("refr",10),focusEntry:E("focusEntry",vt.dist),focusStreet:E("focusStreet",8.5)},V={enter:E("timeEnter",.9),msg2:E("timeMsg2",2.4),input:E("timeInput",3),replyDelay:E("timeReplyDelay",1.45),tapDelay:E("timeTapDelay",1.75),raiseDur:E("timeRaise",2),orbDelay:E("timeOrb",1.5),orbDur:E("timeOrbDur",2.6),titleDelay:E("timeTitle",2),orbHideAt:E("timeOrbHide",.4),endDelay:E("timeEnd",9),freeze:j("freeze",!1),speed:E("speed",1)},st={hud:j("hud",!1),autoplay:j("autoplay",!1)||j("shot",!1),shot:Ce("shot",null),flatBg:j("flatbg",!1),t:E("t",NaN),bench:j("bench",!1),preloadParam:j("preload",!1),shellPortrait:null},lt={linear:s=>s,outCubic:s=>1-Math.pow(1-s,3),inCubic:s=>s*s*s,inOutCubic:s=>s<.5?4*s*s*s:1-Math.pow(-2*s+2,3)/2,outQuart:s=>1-Math.pow(1-s,4),outExpo:s=>s>=1?1:1-Math.pow(2,-10*s),inOutSine:s=>-(Math.cos(Math.PI*s)-1)/2,smooth:s=>s*s*(3-2*s),outBack:s=>1+2.2*Math.pow(s-1,3)+1.2*Math.pow(s-1,2)};var ee=class{constructor(){this.list=[]}add(t,e,o,i,n=a=>a,r=null){let a=t[e];if(i<=0)return t[e]=o,r&&r(),null;let c={obj:t,key:e,from:a,to:o,dur:i,t:0,ease:n,onDone:r};return this.list.push(c),c}remove(t){let e=this.list.indexOf(t);e>=0&&this.list.splice(e,1)}cancel(t,e){this.list=this.list.filter(o=>!(o.obj===t&&o.key===e))}update(t){for(let e=this.list.length-1;e>=0;e--){let o=this.list[e];o.t+=t;let i=Math.min(1,o.t/o.dur);o.obj[o.key]=o.from+(o.to-o.from)*o.ease(i),i>=1&&(this.list.splice(e,1),o.onDone&&o.onDone())}}clear(){this.list.length=0}},Bt=(s,t,e)=>s<t?t:s>e?e:s,uo=s=>Bt(s,0,1),jo=(s,t,e)=>s+(t-s)*e,Ht=(s,t,e,o)=>jo(s,t,1-Math.exp(-e*o));var $o=new Map;function Z(s,t){let e=$o.get(s);if(e)for(let o of e)try{o(t)}catch(i){console.error("[bus]",s,i)}}var J={ENTER:"audio:enter",BUBBLE:"audio:bubble",BUZZ:"audio:buzz",TYPING:"audio:typing",SEND:"audio:send",PHONE_DOWN:"audio:phoneDown",TITLE:"audio:title",ORB:"audio:orb"};var Ko="act3",Qo=0,oe=[];function Re(){try{return window.parent&&window.parent!==window}catch{return!1}}function Pe(s,t={}){let e={v:1,type:s,act:Ko,seq:++Qo,payload:t};if(oe.push({t:performance.now(),type:s,payload:t}),oe.length>120&&oe.shift(),!Re())return st.hud&&console.log("[msg:local]",s,t),!1;try{return window.parent.postMessage(e,"*"),!0}catch(o){return console.warn("[msg] postMessage \u5931\u8D25",o),!1}}var ho=s=>Pe("ready",{assetBytes:s}),lo=s=>Pe("progress",{p:Math.max(0,Math.min(1,s))}),ke=s=>Pe("input",{locked:!!s});function fo(s){window.addEventListener("message",t=>{let e=t.data;!e||e.v!==1||typeof e.type!="string"||s(e.type,e.payload||{})})}function Ue(){return oe.slice()}function po(){window.__act3Messages=Ue}var Jo=`#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in uvec4 aPacked;
layout(location=2) in float aRand;
uniform vec3 uEye,uRight,uUp,uFwd;
uniform mat4 uModel;
uniform float uFocal,uW,uH,uSizeMul,uDpr,uTime,uDrift,uWind,uDebug;
uniform float uFogOn,uFogDist,uFogMax,uDissolve;
uniform float uSizeScale;
uniform float uDetail;
uniform float uDotRatio;
// \u9F20\u6807\u6270\u52A8\uFF1A\u6BCF\u69FD (\u5C4F\u5E55px x, \u5C4F\u5E55px y, \u534A\u5F84px, \u5E74\u9F84s) + \u632F\u5E45\uFF1B\u53EA\u5728\u6807\u9898\u9636\u6BB5\u4F20\u5165
uniform vec4 uPokes[6];
uniform float uPokeAmp[6];
uniform int uPokeCount;
out vec3 vCol;
out float vFog;
out float vFade;
const float LNLO = -7.824046, LNSC = 5.703782;
void main(){
  vec3 p = (uModel * vec4(aPos, 1.0)).xyz;
  vec3 col = vec3(aPacked.rgb) / 255.0;
  uint pak = aPacked.a;
  bool foliage = (pak & 128u) != 0u;
  if (uDebug > 0.5 && foliage) col = vec3(1.0, 0.0, 1.0);
  float t = float(pak & 127u) / 126.0;
  float scale = exp(LNLO + t * LNSC);
  float ph = fract(sin(dot(aPos, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831;
  // \u5168\u5C40\u5FAE\u6F02\u79FB\uFF08\u70B9\u4E91\u547C\u5438\uFF09
  p += uDrift * 0.010 * vec3(sin(uTime * 0.7 + ph), sin(uTime * 0.9 + ph * 1.7) * 0.6, sin(uTime * 1.1 + ph * 2.3));
  float ochre = smoothstep(.015,.095,col.g-col.b) * smoothstep(.53,.78,col.g/max(col.r,.01));
  float leaf = smoothstep(.92,2.05,p.y) * max(.8*float(foliage),ochre) * (1.-smoothstep(.060,.115,scale));
  if (leaf*uWind > .001) {
    float front = dot(p.xz,vec2(.86,.50));
    float wave = sin(front*1.35-uTime*1.72+ph*.09);
    float gust = leaf * (.10 + .90*pow(.5+.5*sin(front*.55-uTime*.78),4.));
    p.xz += uWind * 0.045 * wave * gust * vec2(0.55, 0.83);
    p.y  += uWind * 0.022 * wave * gust;
  }
  // \u624B\u673A\u7C92\u5B50\u6EB6\u89E3\uFF1A\u6574\u4F53\u4E0A\u98D8 + \u5411\u5916\u6563\u5F00\uFF0C\u5C3A\u5BF8\u8870\u51CF
  float fade = 1.0;
  if (uDissolve > 0.0) {
    float d = uDissolve;
    vec3 dir = normalize(vec3(sin(aRand * 6.2831) * 0.8, 1.0, cos(aRand * 6.2831 * 1.7) * 0.6));
    p += dir * (d * 0.70) * (0.35 + aRand * 0.65);
    p.y += d * d * 0.25;
    fade = clamp(1.0 - d * 1.05, 0.0, 1.0);
    scale *= (1.0 - d * 0.80);
  }
  vec3 q = p - uEye;
  float z = dot(q, uFwd);
  if (z <= 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec2 scr = vec2(uFocal * dot(q, uRight) / z, uFocal * dot(q, uUp) / z);
  gl_Position = vec4(scr.x / (uW * 0.5), scr.y / (uH * 0.5), clamp((z - 0.10) / 239.9 * 2.0 - 1.0, -1.0, 1.0), 1.0);
  // \u70B9\u5F84\u89C4\u5219\uFF08\u4E0E act2 \u7EDF\u4E00\u7684"\u9053\u5177\u6E05\u6670\u5EA6"\u7B97\u6CD5\uFF09\uFF1A
  //   uDotRatio > 0  \u2192 \u4E0A\u754C = \u5C4F\u5E55\u6295\u5F71\u95F4\u8DDD \xD7 dotRatio\uFF08\u8FDC\u8FD1\u8DDD\u79BB\u90FD\u4E0D\u7CCA\uFF0C\u624B\u673A/\u5145\u7535\u5B9D 1.35\uFF09
  //   uDotRatio = 0  \u2192 \u6574\u573A\u666F\u65E7\u89C4\u5219\uFF08clamp(2.6\xD7\u6295\u5F71, 1, 8)\uFF09\uFF0C\u7B2C\u4E09\u5E55\u8857\u666F\u7EE7\u7EED\u7528
  float projSpan = uFocal * scale / z;
  float sizePx;
  if (uDotRatio > 0.0) {
    sizePx = clamp(projSpan * 3.0, projSpan * 1.1, projSpan * uDotRatio);
  } else {
    sizePx = clamp(uFocal * scale * 2.6 / z, 1.0, 8.0);
    sizePx *= mix(1.0,mix(.88,1.02,smoothstep(2.5,7.5,z)),uDetail);
  }
  gl_PointSize = sizePx * uSizeMul * uDpr * uSizeScale;
  // \u9F20\u6807\u6270\u52A8\uFF1A\u5C4F\u5E55\u7A7A\u95F4\u9AD8\u65AF\u51B2\u51FB + \u963B\u5C3C\u56DE\u6446\uFF08\u7EA6 2.5 s \u5F52\u96F6\uFF0C\u98CE\u573A\u7EE7\u7EED\u53E0\u52A0\uFF09\u3002
  // \u53F6\u5B50\u6743\u91CD\u6700\u9AD8\uFF1B\u6811\u5E72/\u8DEF\u9762\u53EA\u8F7B\u5FAE\u8BA9\u4F4D\uFF0C\u907F\u514D\u6574\u5E45\u753B\u9762\u50CF\u6C34\u9762\u4E00\u6837\u6643\u3002
  if (uPokeCount > 0) {
    vec2 sp = vec2(uW * 0.5 + scr.x, uH * 0.5 - scr.y);
    float loose = mix(0.14, 1.0, float(foliage));
    vec2 push = vec2(0.0);
    float swell = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uPokeCount) break;
      vec4 pk = uPokes[i];
      vec2 d = sp - pk.xy;
      float fall = exp(-dot(d, d) / (2.0 * pk.z * pk.z));
      float env = exp(-pk.w * 2.15);
      // \u5148\u662F\u4E00\u8BB0\u671D\u5916\u7684\u51B2\u51FB\uFF08t=0 \u5C31\u6700\u5927\uFF09\uFF0C\u7136\u540E\u963B\u5C3C\u56DE\u6446\u7A7F\u8FC7\u96F6\u4F4D\u56DE\u5230\u539F\u4F4D\uFF1B
      // \u540C\u76F8\u9635\u98CE\u4FDD\u8BC1\u5149\u6807\u9644\u8FD1\u6574\u7247\u53F6\u7247\u4E00\u8D77\u52A8\uFF0C\u9010\u70B9\u76F8\u4F4D\u53EA\u8D1F\u8D23\u9897\u7C92\u611F\u3002
      float phi = length(d) * 0.05;
      float gust = .85 * cos(pk.w * 8.0 + phi * .6) + .25 * sin(pk.w * 13.0 + ph * 3.1 + phi);
      float a = uPokeAmp[i] * fall * env;
      vec2 dir = dot(d, d) > 0.04 ? normalize(d) : vec2(0.0);
      push += dir * gust * a * 92.0;
      swell += a * gust;
    }
    push *= loose;
    gl_Position.xy += push * 2.0 / vec2(uW, uH);
    gl_PointSize *= clamp(1.0 + 0.30 * swell * loose, 0.55, 1.8);
  }
  vCol = col;
  vFog = uFogOn * clamp((1.0 - exp(-z / uFogDist)) * 1.25, 0.0, uFogMax);
  vFade = fade;
}`,ts=`#version 300 es
precision highp float;
in vec3 vCol;
in float vFog;
in float vFade;
uniform vec3 uFogColor;
uniform float uNearContrast, uNearSat, uDebug;
out vec4 o;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main(){
  if (vFade <= 0.001) discard;
  vec3 c = vCol;
  // \u5927\u6C14\u6563\u5C04\uFF1A\u8FDC \u2192 \u53D8\u6DE1/\u53D8\u4EAE/\u504F\u51B7
  c = mix(c, uFogColor, vFog);
  // \u8FD1\u666F\u5BF9\u6BD4\u56DE\u6536\uFF08lead\uFF1A10\u201315%\uFF09\uFF0C\u96FE\u6743\u91CD\u8D8A\u4F4E\u8D8A\u5F3A
  float near = 1.0 - vFog;
  c = c + (c - 0.5) * uNearContrast * near;
  float l = dot(c, LUMA);
  c = mix(vec3(l), c, 1.0 + uNearSat * near);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,Ft=class s{constructor(t,e){this.gl=t,this.count=e.count,this.isPhone=!!e.isPhone,this.vao=t.createVertexArray(),this.buf=t.createBuffer(),t.bindVertexArray(this.vao),t.bindBuffer(t.ARRAY_BUFFER,this.buf),t.bufferData(t.ARRAY_BUFFER,e.buffer,t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,3,t.FLOAT,!1,16,0),t.enableVertexAttribArray(1),t.vertexAttribIPointer(1,4,t.UNSIGNED_BYTE,16,12),this.isPhone&&e.rand?(this.randBuf=t.createBuffer(),t.bindBuffer(t.ARRAY_BUFFER,this.randBuf),t.bufferData(t.ARRAY_BUFFER,e.rand,t.STATIC_DRAW),t.enableVertexAttribArray(2),t.vertexAttribPointer(2,1,t.FLOAT,!1,0,0)):(t.disableVertexAttribArray(2),t.vertexAttrib1f(2,.5)),t.bindVertexArray(null),this.prog=null}static createProgram(t){if(s._prog)return s._prog;let e=et(t,Jo,ts),o=ot(t,e,["uEye","uRight","uUp","uFwd","uModel","uFocal","uW","uH","uSizeMul","uDpr","uTime","uDrift","uWind","uDebug","uFogOn","uFogDist","uFogMax","uFogColor","uNearContrast","uNearSat","uDissolve","uSizeScale","uDotRatio","uDetail","uPokes","uPokeAmp","uPokeCount"]);return s._prog=e,s._u=o,e}draw(t){let e=this.gl,o=s.createProgram(e),i=s._u;e.useProgram(o);let{camera:n,W:r,H:a,look:c,time:h,dpr:u,sizeMul:l,fogOn:d}=t,{right:p,up:y,fwd:m}=n.basis(),b=n.focal(a);e.uniform3fv(i.uEye,n.pos),e.uniform3fv(i.uRight,p),e.uniform3fv(i.uUp,y),e.uniform3fv(i.uFwd,m),e.uniform1f(i.uFocal,b),e.uniform1f(i.uW,r),e.uniform1f(i.uH,a),e.uniform1f(i.uSizeMul,l),e.uniform1f(i.uDpr,u),e.uniform1f(i.uTime,h),e.uniform1f(i.uDrift,t.drift??1),e.uniform1f(i.uWind,t.wind??1.5),e.uniform1f(i.uDebug,0),e.uniform1f(i.uFogOn,d?1:0),e.uniform1f(i.uFogDist,c.fogDist),e.uniform1f(i.uFogMax,c.fogMax),e.uniform3fv(i.uFogColor,c.fogColor),e.uniform1f(i.uNearContrast,c.nearContrast),e.uniform1f(i.uNearSat,c.nearSat),e.uniformMatrix4fv(i.uModel,!1,t.model||es),e.uniform1f(i.uDissolve,t.dissolve||0),e.uniform1f(i.uSizeScale,t.sizeScale??1),e.uniform1f(i.uDetail,this.isPhone?0:t.detail??1),e.uniform1f(i.uDotRatio,t.dotRatio??0);let w=t.pokes;w&&w.n>0?(e.uniform4fv(i.uPokes,w.xyra),e.uniform1fv(i.uPokeAmp,w.amp),e.uniform1i(i.uPokeCount,w.n|0)):e.uniform1i(i.uPokeCount,0),e.bindVertexArray(this.vao),e.drawArrays(e.POINTS,0,this.count),e.bindVertexArray(null)}},es=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);function mo(s){return{buffer:s,count:Math.floor(s.byteLength/16)}}function se(s){let t=(Math.log(Math.max(4e-4,s))-Math.log(4e-4))/Math.log(300);return Math.max(1,Math.min(127,Math.round(t*126)))}var os=`#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.9999, 1.0); }`,ss=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec3 uRight, uUp, uFwd, uSunDir;
uniform vec3 uHorizon, uZenith, uCool, uSunCol;
uniform float uW, uH, uFocal, uTime, uSunDisc;

float hash(vec2 p){ return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
             mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main(){
  vec2 ndc = vUv * 2.0 - 1.0;
  float tanH = (uH * 0.5) / uFocal;
  vec3 d = normalize(uRight * ndc.x * (uW / uH) * tanH + uUp * ndc.y * tanH + uFwd);
  float el = clamp(d.y, -1.0, 1.0);
  float g = pow(clamp(el, 0.0, 1.0), 0.55);
  vec3 c = mix(uHorizon, uZenith, g);
  // \u5929\u9876\u8F7B\u51B7\uFF08\u5F88\u8F7B\uFF1A\u8D8A\u9760\u4E0A\u8D8A\u591A\uFF0C\u6700\u591A 28%\uFF09
  c = mix(c, uCool, smoothstep(0.30, 0.95, el) * 0.28);
  // \u5730\u5E73\u7EBF\u4EE5\u4E0B\uFF1A\u6696\u7070\u96FE\uFF0C\u4E0D\u8981\u9ED1
  c = mix(c, vec3(105.,83.,71.) / 255., 1. - smoothstep(-.17,.018,el));
  // \u4F4E\u9891\u4E91\uFF08\u6781\u8F7B\u7684\u660E\u6697\uFF0C\u907F\u514D"\u5EC9\u4EF7\u7EAF\u6E10\u53D8"\uFF09
  float n = fbm(d.xz * 2.6 + vec2(d.y * 1.7) + uTime * 0.004);
  c *= 0.965 + n * 0.07;
  // \u592A\u9633
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunCol * pow(s, 900.0) * uSunDisc;
  c += uSunCol * pow(s, 22.0) * 0.13;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,xo={pale:{horizon:[.93,.885,.83],zenith:[.735,.78,.855],cool:[.61,.675,.795],sunCol:[1,.905,.735]},paledusk:{horizon:[.945,.835,.715],zenith:[.72,.75,.815],cool:[.58,.645,.76],sunCol:[1,.865,.665]},dusk:{horizon:[.93,.69,.49],zenith:[.43,.49,.62],cool:[.39,.455,.59],sunCol:[1,.75,.45]},day:{horizon:[.76,.815,.875],zenith:[.385,.545,.755],cool:[.32,.49,.75],sunCol:[1,.965,.9]}},ie=class{constructor(t,e){this.gl=t,this.vao=e,this.prog=et(t,os,ss),this.u=ot(t,this.prog,["uRight","uUp","uFwd","uSunDir","uHorizon","uZenith","uCool","uSunCol","uW","uH","uFocal","uTime","uSunDisc"]),this.palette="pale",this.sunDir=[-.62,.35,-.7],this.sunDisc=1.6}setPalette(t){xo[t]&&(this.palette=t)}draw({camera:t,W:e,H:o,time:i}){let n=this.gl,r=this.u,{right:a,up:c,fwd:h}=t.basis(),u=xo[this.palette],l=Math.hypot(...this.sunDir)||1;n.useProgram(this.prog),n.uniform3fv(r.uRight,a),n.uniform3fv(r.uUp,c),n.uniform3fv(r.uFwd,h),n.uniform3fv(r.uSunDir,this.sunDir.map(d=>d/l)),n.uniform3fv(r.uHorizon,u.horizon),n.uniform3fv(r.uZenith,u.zenith),n.uniform3fv(r.uCool,u.cool),n.uniform3fv(r.uSunCol,u.sunCol),n.uniform1f(r.uW,e),n.uniform1f(r.uH,o),n.uniform1f(r.uFocal,t.focal(o)),n.uniform1f(r.uTime,i),n.uniform1f(r.uSunDisc,this.sunDisc),pt(n,this.vao)}};function is(){let s=[],t=2010883,e=()=>(t=Math.imul(t,1664525)+1013904223>>>0,t/4294967296);function o(i,n,r){for(let a=0;a<i;a++)for(let c=0;c<n;c++){let h=(a+e())/i,u=2*(c+e())/n-1;s.push(h*(.64+.36*h),u,e()-.5,e(),e(),e(),r)}}return o(42,9,0),o(90,10,1),new Float32Array(s)}var vo=378,rs=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aSite;
layout(location=2) in vec4 aMaterial;
uniform vec3 uOrigin,uAlong,uHeight,uThickness,uEye,uRight,uUp,uFwd;
uniform vec2 uSize;
uniform float uFocal,uAge,uScale,uLift;
out vec2 vLocal;
flat out float vDensity,vCrystal,vDepth;
flat out vec2 vFlow;
void main(){
  vCrystal=aMaterial.w;
  float u=aSite.x,v=aSite.y,z=aSite.z+.27*(vCrystal-.44),seed=aMaterial.z;
  float fold=sin(9.*u+3.1*v+2.*z-.22*uAge);
  float taper=(1.-.19*u)*(1.-smoothstep(.72,1.04,u));
  vec3 p=uOrigin+u*uAlong+uHeight*(v*taper+.10*fold+.040*sin(u*19.+.13*uAge));
  p+=uThickness*(z*(1.-.45*u)+.22*fold);
  p.y+=uLift;
  vec3 q=p-uEye;
  vDepth=dot(q,uFwd);
  if(vDepth<=.05){gl_Position=vec4(2.,2.,0.,1.);return;}
  vec2 haze=vec2(.45+.34*aMaterial.x,.20+.21*aMaterial.y)*uScale;
  vec2 cut=vec2(.018+.068*aMaterial.x*aMaterial.x,.014+.044*aMaterial.y);
  vec2 radius=clamp(mix(haze,cut,vCrystal)*(1.-.19*u)*uFocal/vDepth,vec2(.65),vec2(uSize.y*.22));
  vec2 offset=aCorner*radius;
  offset.y+=offset.x*(.13*fold-.08)*(1.-vCrystal);
  vLocal=aCorner;
  vec2 pixel=uFocal*vec2(dot(q,uRight),dot(q,uUp))/vDepth+offset;
  gl_Position=vec4(pixel*2./uSize,0.,1.);
  float hem=1.-smoothstep(.46,1.1,abs(v+.12*fold));
  float ends=smoothstep(0.,.075,u)*(1.-smoothstep(.76,1.,u));
  float wisp=.35+.65*smoothstep(-.65,.85,cos(6.7*v-8.*u+1.35*z+.95*fold));
  float reveal=smoothstep(-.08,1.18,uAge-.63*u-.15*seed);
  vDensity=hem*ends*reveal*mix(wisp*(.68+.41*aMaterial.x),.65+.74*aMaterial.x,vCrystal);
  vec2 drift=vec2(.58*fold,.30*cos(6.*u+3.*v+.17*uAge));
  vFlow=mix(drift,vec2(cos(6.283185*seed),sin(6.283185*seed)),vCrystal)*clamp(5.*uScale/vDepth,.27,1.);
}`,ns=`#version 300 es
precision highp float;
uniform sampler2D tDepth;
uniform vec2 uSize;
in vec2 vLocal;
flat in float vDensity,vCrystal,vDepth;
flat in vec2 vFlow;
out vec4 frag;
void main(){
  float bell=max(0.,1.-dot(vLocal,vLocal));
  vec2 edges=clamp((1.-abs(vLocal))/max(fwidth(vLocal),vec2(.001)),0.,1.);
  float tau=vDensity*mix(bell*bell,edges.x*edges.y,vCrystal);
  if(tau<.014)discard;
  vec2 uv=gl_FragCoord.xy/uSize;
  // This scan has unreliable individual leaf depths. Only a continuous,
  // close foreground patch can occlude the installation.
  float limit=(min(1.35,vDepth-.12)-.16)/239.9;
  if(texture(tDepth,uv).r<limit){
    vec2 d=.008*uSize.y/uSize;
    float front=max(texture(tDepth,uv+d).r,texture(tDepth,uv-d).r);
    front=max(front,max(texture(tDepth,uv+vec2(d.x,-d.y)).r,texture(tDepth,uv+vec2(-d.x,d.y)).r));
    if(front<limit)discard;
  }
  // Sum flow, crystal mass and optical depth. Read the street once per
  // affected output pixel at resolve, irrespective of particle overdraw.
  frag=vec4(.5+.5*vFlow,vCrystal,1.)*(tau/6.);
}`,as=`#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aSite;
layout(location=2) in vec4 aMaterial;
uniform vec3 uOrigin,uAlong,uHeight,uThickness,uEye,uRight,uUp,uFwd;
uniform vec2 uSize;
uniform float uFocal,uAge,uLift;
uniform int uPokeN;
uniform vec4 uPokes[6];
uniform float uPokeAmp[6];
out vec2 vLocal;
flat out float vSeed,vDepth,vDensity,vBoost;
float hs(float x){return fract(sin(x*127.1)*43758.5453);}
void main(){
  float u=aSite.x,v=aSite.y,z=aSite.z+.27*(1.-.44),seed=aMaterial.z;
  float fold=sin(9.*u+3.1*v+2.*z-.22*uAge);
  float taper=(1.-.19*u)*(1.-smoothstep(.72,1.04,u));
  vec3 p=uOrigin+u*uAlong+uHeight*(v*taper+.10*fold+.040*sin(u*19.+.13*uAge));
  p+=uThickness*(z*(1.-.45*u)+.22*fold);
  p.y+=uLift;
  vec3 q=p-uEye;
  vDepth=dot(q,uFwd);
  if(vDepth<=.05){gl_Position=vec4(2.,2.,0.,1.);return;}
  vec2 cut=vec2(.018+.068*aMaterial.x*aMaterial.x,.014+.044*aMaterial.y)*.84;
  // \u9010\u9897\u5C3A\u5BF8\u5DEE\uFF08\u504F\u5C0F\u4E3A\u4E3B\uFF0C\u6700\u5927\u4ECD\u843D\u5728\u96FE\u573A\u91CC\u540C\u4E00\u9897\u65B9\u6676\u7684\u8986\u76D6\u5185 \u2192 \u95E8\u7981 outside=0 \u4E0D\u53D8\uFF09
  cut*=mix(.62,1.18,hs(seed*53.1+7.7));
  vec2 radius=clamp(cut*(1.-.19*u)*uFocal/vDepth,vec2(.5),vec2(uSize.y*.2));
  vec2 pixel=uFocal*vec2(dot(q,uRight),dot(q,uUp))/vDepth;
  // \u5149\u6807\u6270\u52A8\uFF1A\u5C4F\u5E55\u7A7A\u95F4\u9AD8\u65AF \u2192 \u6676\u4F53\u88AB\u63A8\u5F00\uFF08\u6BD4\u96FE\u786C\uFF09+ \u77ED\u6682\u63D0\u4EAE\u3002
  float boost=0.;
  if(uPokeN>0){
    vec2 push=vec2(0.);
    for(int i=0;i<6;i++){
      if(i>=uPokeN)break;
      vec4 hit=uPokes[i];
      vec2 dv=pixel-hit.xy;
      float g=exp(-dot(dv,dv)/max(hit.z*hit.z,1.));
      float age=hit.w;
      float damp=exp(-age*1.25)*(1.-exp(-age*16.));
      float ring=.5+.5*sin(age*15.+float(i)*2.4);
      float k=g*damp*uPokeAmp[i];
      push+=normalize(dv+vec2(1e-4))*k*(.55+.65*ring);
      boost+=k;
    }
    pixel+=push*18.;
    radius*=1.+.25*min(boost,1.5);
  }
  vLocal=aCorner;
  gl_Position=vec4((pixel+aCorner*radius)*2./uSize,0.,1.);
  // \u4E0E\u96FE\u573A\u540C\u6E90\u7684\u5BC6\u5EA6/\u8986\u76D6\u8BED\u4E49\uFF08\u8FD1\u666F\u906E\u6321\u4E0E\u5F71\u54CD\u8303\u56F4\u5224\u636E\u4E00\u81F4\uFF09
  float hem=1.-smoothstep(.46,1.1,abs(v+.12*fold));
  float ends=smoothstep(0.,.075,u)*(1.-smoothstep(.76,1.,u));
  float reveal=smoothstep(-.08,1.18,uAge-.63*u-.15*seed);
  vDensity=hem*ends*reveal*(.65+.74*aMaterial.x);
  vSeed=seed;
  vBoost=min(boost*1.6,1.5);
}`,cs=`#version 300 es
precision highp float;
uniform sampler2D tDepth;
uniform vec2 uSize;
uniform float uFocal,uAge;
uniform vec3 uRight,uUp,uFwd,uSun;
in vec2 vLocal;
flat in float vSeed,vDepth,vDensity,vBoost;
out vec4 frag;
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
  // \u516D\u8FB9\u5207\u9762\u8F6E\u5ED3\uFF08iq \u516D\u8FB9\u5F62 SDF\uFF09\uFF0C\u8FB9\u7F18\u6309 fwidth \u6297\u952F\u9F7F\u3002
  float a=vSeed*6.283185;
  vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*vLocal;
  q=abs(q);
  const vec2 k=vec2(-.8660254,.5);
  q-=2.*min(dot(k,q),0.)*k;
  q-=vec2(clamp(q.x,-.57735,.57735),1.);
  float d=length(q)*sign(q.y);
  float w=fwidth(d)*3.0+.008;   // \u5916\u8F6E\u5ED3\u4FDD\u7559\u8F6F\u8FB9
  float cov=1.-smoothstep(-w,w,d);
  // \u4E0E\u96FE\u573A\u5B8C\u5168\u76F8\u540C\u7684\u5BC6\u5EA6\u95E8\u69DB\u4E0E\u8FD1\u666F\u906E\u6321\u5224\u636E\uFF1A\u6676\u4F53\u5F71\u54CD\u5230\u7684\u50CF\u7D20\u4E00\u5B9A\u843D\u5728
  // \u96FE\u573A alpha \u7684\u8986\u76D6\u5185\uFF0C\u5171\u4EAB\u95E8\u7981\u7684 outside \u5224\u636E\u4E0D\u53D7\u5F71\u54CD\u3002
  vec2 edges=clamp((1.-abs(vLocal))/max(fwidth(vLocal),vec2(.001)),0.,1.);
  float tau=vDensity*edges.x*edges.y;
  if(cov<.02||tau<.014)discard;
  vec2 uv=gl_FragCoord.xy/uSize;
  float limit=(min(1.35,vDepth-.12)-.16)/239.9;
  if(texture(tDepth,uv).r<limit){
    vec2 dd=.008*uSize.y/uSize;
    float front=max(texture(tDepth,uv+dd).r,texture(tDepth,uv-dd).r);
    front=max(front,max(texture(tDepth,uv+vec2(dd.x,-dd.y)).r,texture(tDepth,uv+vec2(-dd.x,dd.y)).r));
    if(front<limit)discard;
  }
  // \u6BCF\u9897\u6676\u4F53\u5185\u90E8\u518D\u5207 2\u20133 \u683C\u786C\u5207\u9762\uFF1A\u660E\u6697\u3001\u6298\u5C04\u65B9\u5411\u3001\u955C\u9762\u6CD5\u7EBF\u90FD\u9010\u683C\u4E0D\u540C\u3002
  float cells=2.+floor(h21(vec2(vSeed*3.1,vSeed*7.7))*2.0);
  vec2 fp=(vLocal*.5+.5)*cells;
  vec2 cf=floor(fp);
  vec2 fwid=fwidth(fp);
  vec2 fd=min(fract(fp),1.-fract(fp))/max(fwid,vec2(1e-3));
  float facetEdge=1.-smoothstep(0.,2.0,min(fd.x,fd.y));   // \u5207\u9762\u4E4B\u95F4\u7684\u7EC6\u4EAE/\u6697\u8FB9
  float h1=h21(cf+vSeed*37.1),h2=h21(cf+vSeed*91.7+13.3),h3=h21(cf+vSeed*57.3+5.1);
  vec2 ndc=gl_FragCoord.xy/uSize*2.-1.;
  float tanHalf=uSize.y/(2.*uFocal);
  vec3 V=normalize(vec3(ndc.x*uSize.x/uSize.y*tanHalf,ndc.y*tanHalf,-1.));
  // \u5207\u9762\u671D\u5411\u5DEE\u5F02\u62C9\u5927\uFF1A\u76F8\u90BB\u5207\u9762\u6CD5\u7EBF\u503E\u89D2\u660E\u663E\u4E0D\u540C
  float t1=(h1-.5)*2.6+.55*sin(uAge*2.6+h1*6.28);
  float t2=(h2-.5)*2.6+.55*cos(uAge*2.1+h2*6.28);
  vec3 N=normalize(-V+vec3(t1,t2,0.));
  vec3 L=normalize(vec3(dot(uSun,uRight),dot(uSun,uUp),-dot(uSun,uFwd)));
  vec3 Hv=normalize(L-V);
  float ndh=max(dot(N,Hv),0.);
  // \u5C16\u5CF0\u955C\u9762\uFF1A\u53EA\u6709\u6CD5\u7EBF\u5BF9\u51C6\u534A\u7A0B\u5411\u91CF\u7684\u5207\u9762\u624D\u95EA\uFF0Cpow \u66F4\u9510\u3001\u5BBD\u6CDB\u9879\u51E0\u4E4E\u53BB\u6389
  float spec=pow(ndh,220.)*4.2+pow(ndh,40.)*.08;
  // \u9010\u9897/\u9010\u5207\u9762\u77ED\u4FC3\u523A\u70B9\uFF1A\u76F8\u4F4D\u72EC\u7ACB + \u77ED\u5305\u7EDC\uFF0C\u5CF0\u503C\u5C16\u3001\u9762\u79EF\u5C0F\uFF0C\u4E0D\u662F\u8FDE\u7EED shimmer
  float burst=pow(max(sin(uAge*2.4+h1*41.3+h2*17.7),0.),24.);
  // \u65B9\u5411\u6027\u68F1\u8FB9\uFF1A\u53EA\u6709\u671D\u5149\u7684\u68F1\u8FB9\u63A5\u5149\uFF08\u6574\u5708\u63CF\u8FB9\u4F1A\u8BFB\u6210\u6C14\u6CE1\uFF09
  vec2 g=vec2(dFdx(d),dFdy(d));
  vec2 Ls=normalize(vec2(dot(uSun,uRight),dot(uSun,uUp))+vec2(1e-4));
  float rim=cov*(1.-cov)*4.*max(dot(normalize(g+vec2(1e-5)),Ls),0.);
  // \u629B\u5149\u7A0B\u5EA6\u4E0E\u8F6E\u5ED3\u6781\u6027\u9010\u9897\u968F\u673A\uFF1A\u4E0D\u662F\u6BCF\u9897\u90FD\u4EAE\u4E00\u5708\uFF08\u907F\u514D\u8BFB\u6210\u6C14\u6CE1\u63CF\u8FB9\uFF09
  float polish=smoothstep(.22,.92,h21(vec2(vSeed*17.3,vSeed*7.1)));
  float rimPol=h21(vec2(vSeed*3.3,vSeed*5.5))*2.-1.;
  // \u5207\u9762\u660E\u6697\uFF1A\u6BCF\u683C\u4E00\u4E2A\u5E73\u8272\u9636 + \u68F1\u8FB9\u6B63\u8D1F\u6781\u6027\uFF08\u4EAE\u68F1/\u6697\u7F1D\uFF09
  float cellTone=(h21(cf+vSeed*23.7)-.5)*.36;
  float edgePol=(h21(cf+vSeed*71.3+9.1)*2.-1.);
  float bright=spec*(.30+.70*burst)*polish+rim*max(rimPol,0.)*(.32+.32*abs(rimPol))
    +max(edgePol,0.)*facetEdge*(.42+.38*abs(edgePol))+vBoost*.7;
  float dark=1.25*facetEdge*max(-edgePol,0.)+.5*max(-cellTone,0.)*2.
    +rim*1.2*max(-rimPol,0.);
  // B \u901A\u9053\u5E26\u7B26\u53F7\u7F16\u7801\uFF1A0.5 \u4EE5\u4E0A=\u63A5\u5149/\u4EAE\u68F1\uFF0C0.5 \u4EE5\u4E0B=\u5207\u9762\u6697\u5206\u754C
  float contrast=(bright-dark)*cov;
  // \u6298\u5C04\u65B9\u5411\u4E0E\u5207\u9762\u6CD5\u7EBF\u540C\u6E90\uFF08\u73BB\u7483\u5207\u9762\u628A\u50CF\u6CBF\u6CD5\u7EBF\u5207\u5411\u63A8\u51FA\u53BB\uFF09
  float ba=vSeed*6.283185;
  float spin=.5*sin(uAge*.75+vSeed*12.)+h3*.5;
  vec2 dir=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*
    normalize(vec2(t1,t2)+.75*vec2(cos(ba),sin(ba)));
  float amp=.55+.45*h3;
  frag=vec4(clamp(dir*amp*.5+.5,0.,1.),clamp(.5+.5*contrast,0.,1.),cov);
}`,re=class{constructor(t){this.gl=t,this.target=new nt(t,2,2),this.crystal=new nt(t,2,2),this.program=et(t,rs,ns),this.crystalProgram=et(t,as,cs),this.u=ot(t,this.program,["uOrigin","uAlong","uHeight","uThickness","uEye","uRight","uUp","uFwd","uSize","uFocal","uAge","uScale","uLift","tDepth"]),this.cu=ot(t,this.crystalProgram,["uOrigin","uAlong","uHeight","uThickness","uEye","uRight","uUp","uFwd","uSize","uFocal","uAge","uLift","uPokeN","uSun","tDepth"]),this.cu.uPokes=t.getUniformLocation(this.crystalProgram,"uPokes[0]"),this.cu.uPokeAmp=Array.from({length:6},(i,n)=>t.getUniformLocation(this.crystalProgram,`uPokeAmp[${n}]`)),this.pokes=new Float32Array(24),this.sun=[-.62,.35,-.7];let e=is();this.count=e.length/7,this.crystalCount=this.count-vo,this.corner=t.createBuffer(),this.buffer=t.createBuffer(),this.vao=t.createVertexArray(),t.bindVertexArray(this.vao),t.bindBuffer(t.ARRAY_BUFFER,this.corner),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0),t.bindBuffer(t.ARRAY_BUFFER,this.buffer),t.bufferData(t.ARRAY_BUFFER,e,t.STATIC_DRAW),t.enableVertexAttribArray(1),t.vertexAttribPointer(1,3,t.FLOAT,!1,28,0),t.vertexAttribDivisor(1,1),t.enableVertexAttribArray(2),t.vertexAttribPointer(2,4,t.FLOAT,!1,28,12),t.vertexAttribDivisor(2,1);let o=vo*28;this.crystalVao=t.createVertexArray(),t.bindVertexArray(this.crystalVao),t.bindBuffer(t.ARRAY_BUFFER,this.corner),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0),t.bindBuffer(t.ARRAY_BUFFER,this.buffer),t.enableVertexAttribArray(1),t.vertexAttribPointer(1,3,t.FLOAT,!1,28,o),t.vertexAttribDivisor(1,1),t.enableVertexAttribArray(2),t.vertexAttribPointer(2,4,t.FLOAT,!1,28,o+12),t.vertexAttribDivisor(2,1),t.bindVertexArray(null)}resize(t,e){let o=Math.min(.5,1024/Math.max(t,e)),i=Math.max(1,Math.round(t*o)),n=Math.max(1,Math.round(e*o));this.target.resize(i,n),this.crystal.resize(i,n)}render(t,e,o){let i=this.gl,{w:n,h:r}=this.target,{right:a,up:c,fwd:h}=t.basis(),u=t.focal(r),l=this.cu;this.crystal.bind(),i.clearColor(0,0,0,0),i.clear(i.COLOR_BUFFER_BIT),i.useProgram(this.crystalProgram),i.bindVertexArray(this.crystalVao),i.uniform3fv(l.uEye,t.pos),i.uniform3fv(l.uRight,a),i.uniform3fv(l.uUp,c),i.uniform3fv(l.uFwd,h),i.uniform3fv(l.uOrigin,o.origin),i.uniform3fv(l.uAlong,o.along),i.uniform3fv(l.uHeight,o.up),i.uniform3fv(l.uThickness,o.thickness),i.uniform1f(l.uAge,o.age),i.uniform1f(l.uLift,o.lift),i.uniform2f(l.uSize,n,r),i.uniform1f(l.uFocal,u),i.uniform3fv(l.uSun,this.sun);let d=o.pokes;if(d&&d.n>0){let y=n/i.drawingBufferWidth,m=Math.min(6,d.n),b=this.pokes;for(let w=0;w<m;w++)b[w*4]=d.xyra[w*4]*y-n*.5,b[w*4+1]=r*.5-d.xyra[w*4+1]*y,b[w*4+2]=d.xyra[w*4+2]*y,b[w*4+3]=d.xyra[w*4+3];i.uniform4fv(l.uPokes,b);for(let w=0;w<m;w++)i.uniform1f(l.uPokeAmp[w],d.amp[w]);i.uniform1i(l.uPokeN,m)}else i.uniform1i(l.uPokeN,0);i.activeTexture(i.TEXTURE0),i.bindTexture(i.TEXTURE_2D,e.depthTex),i.uniform1i(l.tDepth,0),i.enable(i.BLEND),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ONE),i.drawArraysInstanced(i.TRIANGLE_STRIP,0,4,this.crystalCount),i.disable(i.BLEND);let p=this.u;return this.target.bind(),i.clearColor(0,0,0,0),i.clear(i.COLOR_BUFFER_BIT),i.useProgram(this.program),i.bindVertexArray(this.vao),i.uniform3fv(p.uEye,t.pos),i.uniform3fv(p.uRight,a),i.uniform3fv(p.uUp,c),i.uniform3fv(p.uFwd,h),i.uniform3fv(p.uOrigin,o.origin),i.uniform3fv(p.uAlong,o.along),i.uniform3fv(p.uHeight,o.up),i.uniform3fv(p.uThickness,o.thickness),i.uniform1f(p.uAge,o.age),i.uniform1f(p.uLift,o.lift),i.uniform1f(p.uScale,o.scale),i.uniform2f(p.uSize,n,r),i.uniform1f(p.uFocal,u),i.activeTexture(i.TEXTURE0),i.bindTexture(i.TEXTURE_2D,e.depthTex),i.uniform1i(p.tDepth,0),i.enable(i.BLEND),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ONE),i.drawArraysInstanced(i.TRIANGLE_STRIP,0,4,this.count),i.disable(i.BLEND),i.bindVertexArray(null),this.target.tex}};var Nt=`#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`,us=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tColor, tDepth;
uniform vec2 uSceneSize;
uniform float uFocus, uStrength, uMaxCoc, uFrame, uFar;
#define TAPS 42
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float zOf(float d){ return d >= 0.99999 ? 900.0 : d * uFar + 0.1; }
float cocOf(float z){ return clamp(uStrength * abs(z - uFocus) / max(z, 0.25), 0.0, uMaxCoc); }
void main(){
  float d = texture(tDepth, vUv).r;
  float z = zOf(d);
  float coc = cocOf(z);
  float radiusPx = coc * uSceneSize.y * 0.5;   // 1/2 \u5206\u8FA8\u7387\u4E0B\u7684\u534A\u5F84
  vec3 center = texture(tColor, vUv).rgb;
  if (radiusPx < 0.6) { o = vec4(center, 1.0); return; }
  vec3 sum = center;
  float wsum = 1.0;
  const float sector = 1.04719755;
  vec2 texel = 1.0 / uSceneSize;
  for (int i = 0; i < TAPS; i++){
    float fi = float(i);
    float r = radiusPx * sqrt((fi + 0.5) / float(TAPS));
    float a = fi * 2.39996323;
    r *= .8660254 / cos(mod(a,sector)-sector*.5);
    vec2 off = vec2(cos(a), sin(a)) * r * 2.0 * texel;
    vec2 suv = clamp(vUv + off, vec2(0.0), vec2(1.0));
    vec3 sc = texture(tColor, suv).rgb;
    float sz = zOf(texture(tDepth, suv).r);
    float scoc = cocOf(sz) * uSceneSize.y * 0.5;
    float w = smoothstep(r - 1.0, r + 1.0, scoc);
    w *= 1.0 + 2.4 * smoothstep(.62,.94,max(sc.r,max(sc.g,sc.b)));
    sum += sc * w;
    wsum += w;
  }
  o = vec4(sum / wsum, 1.0);
}`,hs=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold, uKnee, uStrength;
void main(){
  vec2 h = uTexel * 0.75;
  vec3 c = texture(tSrc, vUv + vec2(-h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x, -h.y)).rgb
         + texture(tSrc, vUv + vec2(-h.x,  h.y)).rgb
         + texture(tSrc, vUv + vec2( h.x,  h.y)).rgb;
  c *= 0.25;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float w = smoothstep(uThreshold, uThreshold + max(uKnee, 1e-4), lum);
  o = vec4(c * w * uStrength, 1.0);
}`,ls=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uDir;
void main(){
  vec3 c  = texture(tSrc, vUv).rgb * 0.227027;
  c += (texture(tSrc, vUv + uDir * 1.384615).rgb + texture(tSrc, vUv - uDir * 1.384615).rgb) * 0.316216;
  c += (texture(tSrc, vUv + uDir * 3.230769).rgb + texture(tSrc, vUv - uDir * 3.230769).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`,fs=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main(){
  vec2 h = uTexel * 0.5;
  o = vec4(0.25 * (texture(tSrc, vUv + vec2(-h.x,-h.y)).rgb + texture(tSrc, vUv + vec2(h.x,-h.y)).rgb
                 + texture(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture(tSrc, vUv + vec2(h.x, h.y)).rgb), 1.0);
}`,ds=`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D tScene, tBloom, tWide, tRays, tDof, tDepth;
uniform float uBloom, uWide, uRays;
uniform float uExposure, uLift, uContrast, uSaturation, uCurve, uGrain, uVignette, uShoulder;
uniform vec3 uWarmWhite, uWarmTint;
uniform float uWbOn;
uniform float uGreen;
uniform vec3 uWbGain;
uniform vec2 uRes;
uniform float uTime;
uniform float uFocus, uDofStrength, uMaxCoc, uFar, uDofOn;

uniform sampler2D tFrost, tFrostStreet, tCrystal;
uniform bool uFrostOn;
uniform float uCrystal, uRefr;

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main(){
  // \u5168\u5206\u8FA8\u7387\u7EC6\u8282 + \u53EA\u5728\u5931\u7126\u5904\u6DF7\u5165 DOF \u7684 1/2 \u5206\u8FA8\u7387\u7ED3\u679C\uFF08\u907F\u514D\u6574\u5C4F\u53D8\u8F6F\uFF09
  vec3 sharp = texture(tScene, vUv).rgb;
  vec3 c = sharp;
  if (uDofOn > 0.5) {
    float d = texture(tDepth, vUv).r;
    float z = d >= 0.99999 ? 900.0 : d * uFar + 0.1;
    float cocPx = clamp(uDofStrength * abs(z - uFocus) / max(z, 0.25), 0.0, uMaxCoc) * uRes.y;
    float w = smoothstep(1.2, 3.2, cocPx);
    c = mix(sharp, texture(tDof, vUv).rgb, w);
  }
  c += (texture(tBloom, vUv).rgb + texture(tWide, vUv).rgb * uWide) * uBloom;

  // \u4E01\u8FBE\u5C14\u5149\u67F1\uFF1A\u52A0\u8272\uFF1B\u4EAE\u5904\u5C11\u52A0\uFF08\u53F6\u9699/\u6697\u90E8\u66F4\u660E\u663E\uFF09
  if (uRays > 0.001) {
    vec3 rc = texture(tRays, vUv).rgb;
    float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += rc * uRays * (1.0 - clamp(l0 * 0.85, 0.0, 0.55));
  }

  // 1px @1440\xD7810 \u7684\u5C4F\u5E55\u5C3A\u5EA6\uFF1A\u5206\u8FA8\u7387\u4E0E\u50CF\u7D20\u6BD4\u53D8\u5316\u65F6\u504F\u79FB/\u67D4\u5316\u4E00\u8D77\u7F29\u653E
  vec2 px=clamp(uRes.y/810.,.55,2.)/uRes;
  // \u8986\u76D6\u7387\u68AF\u5EA6\u5728\u7EDF\u4E00\u63A7\u5236\u6D41\u91CC\u6C42\uFF08\u5206\u652F\u5185\u7684 fwidth \u672A\u5B9A\u4E49\uFF09\uFF1B
  // \u6676\u4F53\u5C42\u4E5F\u6309\u96FE\u573A alpha \u8986\u76D6\u5F00\u5173\uFF0C\u5171\u4EAB\u95E8\u7981\u7684\u300C\u53EA\u5141\u8BB8\u573A\u5185\u50CF\u7D20\u53D8\u5316\u300D\u5728
  // \u9F20\u6807\u6270\u52A8\uFF08\u6676\u4F53\u88AB\u63A8\u5F00\uFF09\u65F6\u4F9D\u7136\u6210\u7ACB\u3002
  vec4 cry=texture(tCrystal,vUv);
  float cryFres=clamp(fwidth(cry.a)*2.4,0.,1.);
  if(uFrostOn){
    // ---- \u96FE\u5C42\uFF08\u4F4E\u9891\uFF09\uFF1A\u67D4\u8FB9\u6269\u6563 + \u4EAE\u53F6\u5438\u6536\uFF0C\u767D\u5B57\u53EF\u8BFB\u6027\u7684\u6765\u6E90 ----
    vec4 field=texture(tFrost,vUv);
    if(field.a>.001){
      vec3 mean=clamp(field.rgb/max(field.a,1./255.),0.,1.);
      vec2 at=vUv+(mean.rg*2.-1.)*px*3.5;
      vec2 blur=px*7.;
      vec2 crossBlur=vec2(blur.x,-blur.y);
      vec3 soft=.25*(texture(tFrostStreet,at+blur).rgb+texture(tFrostStreet,at-blur).rgb+
                     texture(tFrostStreet,at+crossBlur).rgb+texture(tFrostStreet,at-crossBlur).rgb);
      const vec3 luma=vec3(.2126,.7152,.0722);
      float sun=smoothstep(.30,.91,max(dot(soft,luma),.85*dot(sharp,luma)));
      // Only the diffuse mass absorbs the bright street behind the letters.
      float mistMass=max(0.,field.a-field.b);
      float opacity=.92*(1.-exp(-(5.8+6.4*sun)*mistMass));
      vec3 shifted=texture(tScene,at).rgb;
      vec3 through=mix(soft,shifted,.34-.14*sun);
      vec3 scatter=mix(through,vec3(.32,.29,.24),.10)*(1.-.36*sun);
      c=mix(c,scatter,opacity);
      // ---- \u6676\u4F53\u5C42\uFF08\u9AD8\u9891\uFF09\uFF1A\u9010\u9897/\u9010\u5207\u9762\u6298\u5C04\u504F\u79FB + \u786C\u5207\u9762\u660E\u6697 + \u77ED\u4FC3\u523A\u70B9 ----
      if(cry.a>.004&&uCrystal>.001){
        float cov=cry.a;
        // B \u901A\u9053\u5E26\u7B26\u53F7\uFF1A>0.5 \u63A5\u5149/\u4EAE\u68F1\uFF0C<0.5 \u5207\u9762\u6697\u5206\u754C
        float gs=clamp((cry.b*2.-1.)*1.5,-1.,1.);
        float bright=max(gs,0.),dark=max(-gs,0.);
        // \u7F16\u7801\u65B9\u5411\u968F\u89C6\u89D2/\u65F6\u95F4\u8F7B\u5FAE\u8F6C\u52A8\uFF0C\u504F\u79FB\u91CF\u9ED8\u8BA4 10px\uFF08uRefr \u53EF\u8C03\uFF09
        vec2 dir=cry.rg*2.-1.;
        float spin=.30*sin(uTime*.6+dot(dir,vec2(5.1,2.7)));
        vec2 disp=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*dir*px*uRefr;
        // \u6298\u5C04\uFF1ARGB \u5206\u91CF\u8272\u6563\u52A0\u5927\uFF1B\u78E8\u7802\u53EA\u7559 13%\uFF0C\u8BA9\u201C\u88AB\u79FB\u52A8\u7684\u8857\u666F\u201D\u53EF\u8BFB
        vec3 refr=vec3(texture(tScene,vUv+disp*1.35).r,
                       texture(tScene,vUv+disp).g,
                       texture(tScene,vUv+disp*.72).b);
        vec3 frosted=.5*(texture(tFrostStreet,vUv+disp*.45).rgb+
                         texture(tFrostStreet,vUv+disp*.45+px*7.).rgb);
        vec3 glass=mix(refr,frosted,.13);
        // \u6676\u9762\u53CD\u5C04\u53EA\u7559\u4E00\u70B9\u5FAE\u5149\uFF0C\u4E0D\u62A2\u6298\u5C04
        glass=mix(glass,texture(tFrostStreet,vUv+disp*.2).rgb,.05+.06*cryFres);
        // \u539A\u5EA6\u5438\u6536 + \u51B7/\u6696\u5206\u79BB\uFF0C\u73BB\u7483\u611F\u66F4\u5F3A
        glass*=vec3(1.02,1.0,.955)*.93;
        // \u6676\u4F53\u80CC\u540E\u8FD8\u6709\u96FE\uFF1A\u6D53\u96FE\u5904\u900F\u51FA\u96FE\u8272\uFF0C\u4FDD\u4F4F\u6807\u9898\u540E\u7684\u8FC7\u66DD
        glass=mix(glass,c,clamp(opacity,0.,1.)*.20);
        float aRefr=cov*(.46+.26*cryFres)*uCrystal;
        c=mix(c,glass,aRefr);
        // \u77ED\u4FC3\u523A\u70B9\uFF08\u5C16\u5CF0\u3001\u5C0F\u9762\u79EF\uFF09+ \u5207\u9762\u6697\u5206\u754C\uFF08\u786C\u8FB9\uFF09
        c+=bright*cov*uCrystal*.95*vec3(1.,.965,.90);
        c*=1.-dark*cov*uCrystal*.42;
      }
    }
  }

  c *= uExposure;
  // \u9AD8\u5149 shoulder\uFF1A>\u819D\u70B9\u7684\u4EAE\u90E8\u6307\u6570\u538B\u5230 [k, peak] \u533A\u95F4\uFF08\u6E10\u8FD1 peak=0.97\uFF0C\u4E0D\u662F 1.0\uFF09
  if (uShoulder > 0.01) {
    float m = max(max(c.r, c.g), c.b);
    float k = uShoulder;
    float peak = 0.97;
    if (m > k) {
      float x = (m - k) / max(peak - k, 1e-3);
      float mapped = k + (peak - k) * (1.0 - exp(-x));
      c *= mapped / max(m, 1e-3);
    }
  }
  // \u63D0\u4EAE\u6697\u90E8\uFF08\u6696\u767D\u65B9\u5411\u62AC\u9ED1\uFF09\uFF0C\u4FDD\u6301\u4EAE\u90E8
  c = c * (1.0 - uLift) + uLift * uWarmWhite;
  // \u6811\u51A0\u9009\u62E9\u6027\u8C03\u8272\uFF1A\u53EA\u628A"\u753B\u9762\u4E0A\u90E8 + \u9EC4\u6A59\u8272\u76F8 + \u975E\u624B\u673A\u77E9\u5F62"\u7684\u50CF\u7D20\u5F80\u7EFF\u63A8
  if (uGreen > 0.5) {
    float hd = degrees(atan(1.7320508 * (c.g - c.b), 2.0 * c.r - c.g - c.b));
    hd = mod(hd + 360.0, 360.0);
    float mUp = smoothstep(0.40, 0.80, vUv.y);
    float mHue = smoothstep(20.0, 45.0, hd) * (1.0 - smoothstep(70.0, 90.0, hd));
    float inPhone = step(520.0/1280.0, vUv.x) * step(vUv.x, 840.0/1280.0)
                  * step(0.28, vUv.y) * step(vUv.y, 0.72);
    float m = mUp * mHue * (1.0 - inPhone);
    c = vec3(c.r * (1.0 - 0.10 * m), c.g * (1.0 + 0.18 * m), c.b * (1.0 - 0.02 * m));
  }
  // WB: luminance-preserving channel gain (re-normalise to original luma)
  if (uWbOn > 0.5) {
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    float l0 = dot(c, LUMA);
    vec3 cc = max(c * uWbGain, 0.0);
    float l1 = dot(cc, LUMA);
    cc *= (l0 / max(l1, 1e-4));
    float m = max(max(c.r, c.g), c.b);
    cc = mix(cc, c, smoothstep(0.72, 0.95, m) * 0.6);
    c = cc;
  }
  // \u4F4E\u5BF9\u6BD4
  c = (c - 0.5) * uContrast + 0.5;
  // \u4F4E\u9971\u548C
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  // \u6696\u767D\u504F\u79FB
  c += uWarmTint;
  // \u80F6\u7247 S \u66F2\u7EBF\uFF08\u53EA\u538B\u4E2D\u95F4\u8C03/\u6697\u90E8\uFF0C\u4EAE\u90E8\u4E0D\u52A8\uFF09
  c = c - uCurve * c * (1.0 - c) * (1.0 - c);
  // \u9897\u7C92
  vec2 g = vUv * uRes;
  float n = hash(g + fract(uTime) * 61.7) - 0.5;
  c += n * uGrain;
  // \u6697\u89D2
  vec2 d = vUv - 0.5;
  float r = length(d * vec2(1.05, 0.95)) * 1.42;
  c *= 1.0 - uVignette * pow(clamp(r - 0.42, 0.0, 1.0), 1.7);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,yo=240,ne=class{constructor(t,e,o){this.gl=t,this.vao=e,this.caps=o,this.w=0,this.h=0,this.hdr=o.hdr,this.rt=new nt(t,2,2,{hdr:this.hdr,depth:!0}),this.dof=new nt(t,2,2,{hdr:this.hdr}),this.halfA=new nt(t,2,2,{hdr:this.hdr}),this.halfB=new nt(t,2,2,{hdr:this.hdr}),this.quarterA=new nt(t,2,2,{hdr:this.hdr}),this.quarterB=new nt(t,2,2,{hdr:this.hdr}),this.pDof=et(t,Nt,us),this.uDof=ot(t,this.pDof,["tColor","tDepth","uSceneSize","uFocus","uStrength","uMaxCoc","uFrame","uFar"]),this.pBright=et(t,Nt,hs),this.uBright=ot(t,this.pBright,["tSrc","uTexel","uThreshold","uKnee","uStrength"]),this.pBlur=et(t,Nt,ls),this.uBlur=ot(t,this.pBlur,["tSrc","uDir"]),this.pCopy=et(t,Nt,fs),this.uCopy=ot(t,this.pCopy,["tSrc","uTexel"]),this.pComp=et(t,Nt,ds),this.uComp=ot(t,this.pComp,["tScene","tBloom","tWide","tRays","tDof","tDepth","uBloom","uWide","uRays","uExposure","uLift","uContrast","uSaturation","uCurve","uGrain","uVignette","uWarmWhite","uWarmTint","uRes","uTime","uFocus","uDofStrength","uMaxCoc","uFar","uDofOn","uShoulder","uWbOn","uWbGain","uGreen","tFrost","tFrostStreet","tCrystal","uFrostOn","uCrystal","uRefr"]),this.frost=new re(t),this.frame=0,this.enabled=!0}resize(t,e){t=Math.max(2,Math.floor(t)),e=Math.max(2,Math.floor(e)),!(t===this.w&&e===this.h)&&(this.w=t,this.h=e,this.rt.resize(t,e),this.dof.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.halfA.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.halfB.resize(Math.max(1,t>>1),Math.max(1,e>>1)),this.quarterA.resize(Math.max(1,t>>2),Math.max(1,e>>2)),this.quarterB.resize(Math.max(1,t>>2),Math.max(1,e>>2)),this.frost.resize(t,e))}beginScene(t=[0,0,0,1]){this.rt.bind();let e=this.gl;e.depthMask(!0),e.clearColor(t[0],t[1],t[2],t[3]),e.clearDepth(1),e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT),e.enable(e.DEPTH_TEST),e.depthFunc(e.LESS)}_pass(t,e,o,i){let n=this.gl;n.useProgram(t),n.bindVertexArray(this.vao);for(let[r,a]of Object.entries(e))a&&a.tex&&n.uniform1i(e[r].loc,a.unit);i?i.bind():(_t(n),n.viewport(0,0,this.w,this.h)),pt(n,this.vao)}render(t,e,o,i,n={}){let r=this.gl,a=this.w,c=this.h,h=this.halfA.w,u=this.halfA.h,l=this.quarterA.w,d=this.quarterA.h;r.disable(r.DEPTH_TEST),r.depthMask(!1),o.dofOn&&(this.dof.bind(),r.useProgram(this.pDof),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,this.rt.tex),r.uniform1i(this.uDof.tColor,0),r.activeTexture(r.TEXTURE1),r.bindTexture(r.TEXTURE_2D,this.rt.depthTex),r.uniform1i(this.uDof.tDepth,1),r.uniform2f(this.uDof.uSceneSize,a,c),r.uniform1f(this.uDof.uFocus,n.focus??8.5),r.uniform1f(this.uDof.uStrength,n.dofStrength??1),r.uniform1f(this.uDof.uMaxCoc,n.maxCoc??o.dofMaxCoc),r.uniform1f(this.uDof.uFrame,this.frame%512),r.uniform1f(this.uDof.uFar,yo),pt(r,this.vao)),o.bloomOn&&o.bloomStrength>0&&(this.halfA.bind(),r.useProgram(this.pBright),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,this.rt.tex),r.uniform1i(this.uBright.tSrc,0),r.uniform2f(this.uBright.uTexel,1/a,1/c),r.uniform1f(this.uBright.uThreshold,o.bloomThreshold),r.uniform1f(this.uBright.uKnee,.1),r.uniform1f(this.uBright.uStrength,1),pt(r,this.vao),this._blur(this.halfA.tex,this.halfB,1/h,0),this._blur(this.halfB.tex,this.halfA,0,1/u),this.quarterA.bind(),r.useProgram(this.pCopy),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,this.halfA.tex),r.uniform1i(this.uCopy.tSrc,0),r.uniform2f(this.uCopy.uTexel,1/h,1/u),pt(r,this.vao),this._blur(this.quarterA.tex,this.quarterB,1/l,0,1.6),this._blur(this.quarterB.tex,this.quarterA,0,1/d,1.6));let p=n.frost?this.frost.render(t,this.rt,n.frost):null;p&&(this.quarterB.bind(),r.useProgram(this.pCopy),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,this.rt.tex),r.uniform1i(this.uCopy.tSrc,0),r.uniform2f(this.uCopy.uTexel,2/a,2/c),pt(r,this.vao)),_t(r),r.viewport(0,0,a,c),r.useProgram(this.pComp),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,this.rt.tex),r.uniform1i(this.uComp.tScene,0),r.activeTexture(r.TEXTURE1),r.bindTexture(r.TEXTURE_2D,this.halfA.tex),r.uniform1i(this.uComp.tBloom,1),r.activeTexture(r.TEXTURE2),r.bindTexture(r.TEXTURE_2D,this.quarterA.tex),r.uniform1i(this.uComp.tWide,2);let y=n.raysTex||null;r.activeTexture(r.TEXTURE3),r.bindTexture(r.TEXTURE_2D,y||this.quarterA.tex),r.uniform1i(this.uComp.tRays,3),r.uniform1f(this.uComp.uRays,y&&n.raysAmount||0),r.activeTexture(r.TEXTURE4),r.bindTexture(r.TEXTURE_2D,this.dof.tex),r.uniform1i(this.uComp.tDof,4),r.activeTexture(r.TEXTURE5),r.bindTexture(r.TEXTURE_2D,this.rt.depthTex),r.uniform1i(this.uComp.tDepth,5),r.uniform1f(this.uComp.uDofOn,o.dofOn?1:0),r.uniform1f(this.uComp.uFocus,n.focus??8.5),r.uniform1f(this.uComp.uDofStrength,n.dofStrength??1),r.uniform1f(this.uComp.uMaxCoc,n.maxCoc??o.dofMaxCoc),r.uniform1f(this.uComp.uFar,yo);let m=o.bloomOn&&o.bloomStrength>0?o.bloomStrength:0;r.uniform1f(this.uComp.uBloom,m),r.uniform1f(this.uComp.uWide,.35),r.uniform1f(this.uComp.uExposure,e.exposure),r.uniform1f(this.uComp.uWbOn,e.wb===!1?0:1),r.uniform3fv(this.uComp.uWbGain,e.wbGain||[.9,1,1.22]),r.uniform1f(this.uComp.uGreen,e.green===!1?0:1),r.uniform1f(this.uComp.uShoulder,e.shoulder??0),r.uniform1f(this.uComp.uLift,e.lift),r.uniform1f(this.uComp.uContrast,e.contrast),r.uniform1f(this.uComp.uSaturation,e.saturation),r.uniform1f(this.uComp.uCurve,e.curve),r.uniform1f(this.uComp.uGrain,e.grain),r.uniform1f(this.uComp.uVignette,e.vignette),r.uniform3fv(this.uComp.uWarmWhite,e.warmWhite),r.uniform1f(this.uComp.uWbOn,e.wb===!1?0:1),r.uniform3fv(this.uComp.uWbGain,e.wbGain||[.9,1,1.22]),r.uniform1f(this.uComp.uGreen,e.green===!1?0:1),r.uniform3fv(this.uComp.uWarmTint,e.warmTint),r.uniform2f(this.uComp.uRes,a,c),r.uniform1f(this.uComp.uTime,i),r.activeTexture(r.TEXTURE6),r.bindTexture(r.TEXTURE_2D,p||this.rt.tex),r.uniform1i(this.uComp.tFrost,6),r.uniform1i(this.uComp.uFrostOn,p?1:0),r.activeTexture(r.TEXTURE7),r.bindTexture(r.TEXTURE_2D,p?this.quarterB.tex:this.rt.tex),r.uniform1i(this.uComp.tFrostStreet,7),r.activeTexture(r.TEXTURE8),r.bindTexture(r.TEXTURE_2D,p?this.frost.crystal.tex:this.rt.tex),r.uniform1i(this.uComp.tCrystal,8),r.uniform1f(this.uComp.uCrystal,o.crystalOn===!1?0:o.crystalMix??1),r.uniform1f(this.uComp.uRefr,o.refrPx??10),pt(r,this.vao),this.frame++}_blur(t,e,o,i,n=1){let r=this.gl;e.bind(),r.useProgram(this.pBlur),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_2D,t),r.uniform1i(this.uBlur.tSrc,0),r.uniform2f(this.uBlur.uDir,o*n,i*n),pt(r,this.vao)}};var ae=(s,t,e)=>{let o=[[0,0],[s,0],[s,t],[0,t]],i=[],n=[];for(let a=0;a<4;a++){let[c,h]=o[a],[u,l]=e[a];i.push([c,h,1,0,0,0,-u*c,-u*h]),n.push(u),i.push([0,0,0,c,h,1,-l*c,-l*h]),n.push(l)}let r=8;for(let a=0;a<r;a++){let c=a;for(let u=a+1;u<r;u++)Math.abs(i[u][a])>Math.abs(i[c][a])&&(c=u);if(Math.abs(i[c][a])<1e-12)return null;c!==a&&([i[c],i[a]]=[i[a],i[c]],[n[c],n[a]]=[n[a],n[c]]);let h=i[a][a];for(let u=a;u<r;u++)i[a][u]/=h;n[a]/=h;for(let u=0;u<r;u++){if(u===a)continue;let l=i[u][a];if(l){for(let d=a;d<r;d++)i[u][d]-=l*i[a][d];n[u]-=l*n[a]}}}return n},bo=(s,t)=>[s[0]*t[0]+s[4]*t[1]+s[8]*t[2]+s[12],s[1]*t[0]+s[5]*t[1]+s[9]*t[2]+s[13],s[2]*t[0]+s[6]*t[1]+s[10]*t[2]+s[14]],ce=class{constructor(t,{w:e=.0722,h:o=.1567,cssW:i=280}={}){this.w=e,this.h=o,this.cssW=i,this.cssH=Math.round(i*(o/e)),this.el=document.createElement("div"),this.el.id="screen",this.el.innerHTML=`
      <img id="screenPhoto" class="photo-main" src="./media/photo-placeholder.jpg" alt="">
      <img id="screenPhotoGlow" class="photo-glow" src="./media/photo-placeholder.jpg" alt="" aria-hidden="true">
      <div class="photo-vignette"></div>
      <div class="photo-grain"></div>
      <div class="screen-bar"><span id="screenTime">16:42</span><span>5G&nbsp;&nbsp;\u25AE</span></div>
      <button class="notice" hidden><small>\u6D88\u606F\u3000\xB7\u3000\u521A\u521A</small><strong>\u6797\u5C0F\u96E8</strong>\u665A\u4E0A\u5403\u591C\u5BB5\u6765\u4E0D\u6765\uFF1F</button>
      <div class="screen-head" id="screenHead">\u6797\u5C0F\u96E8</div>
      <div class="screen-caption" id="screenCaption"></div>
      <div class="screen-glare"></div>
      <div class="screen-chat" id="screenChat"></div>
      <div class="screen-kb" id="screenKb">
        <div class="kb-text" id="kbText"></div>
        <div class="kb-rows">
          <div class="kb-row"><i data-k="q">Q</i><i data-k="w">W</i><i data-k="e">E</i><i data-k="r">R</i><i data-k="t">T</i><i data-k="y">Y</i><i data-k="u">U</i><i data-k="i">I</i><i data-k="o">O</i><i data-k="p">P</i></div>
          <div class="kb-row"><i data-k="a">A</i><i data-k="s">S</i><i data-k="d">D</i><i data-k="f">F</i><i data-k="g">G</i><i data-k="h">H</i><i data-k="j">J</i><i data-k="k">K</i><i data-k="l">L</i></div>
          <div class="kb-row"><i data-k="backspace" class="wide2">\u232B</i><i data-k="z">Z</i><i data-k="x">X</i><i data-k="c">C</i><i data-k="v">V</i><i data-k="b">B</i><i data-k="n">N</i><i data-k="m">M</i><i data-k="send" class="wide2 send">\u53D1\u9001</i></div>
          <div class="kb-row"><i data-k="space" class="wide6">\u7A7A\u683C</i></div>
        </div>
      </div>
    `,this.el.style.width=this.cssW+"px",this.el.style.height=this.cssH+"px",this.bodyW=this.cssW*1.077,this.bodyH=this.cssH*1.022,this.bodyEl=document.createElement("div"),this.bodyEl.className="phone-body",this.bodyEl.style.width=this.bodyW+"px",this.bodyEl.style.height=this.bodyH+"px",this.bodyOpacity=1,t.appendChild(this.bodyEl),t.appendChild(this.el),this.img=this.el.querySelector("#screenPhoto"),this.imgGlow=this.el.querySelector("#screenPhotoGlow"),this.caption=this.el.querySelector("#screenCaption"),this.glare=this.el.querySelector(".screen-glare"),this.kb=this.el.querySelector("#screenKb"),this.kbText=this.el.querySelector("#kbText"),this.chatEl=this.el.querySelector("#screenChat"),this.kb.onpointerdown=n=>{let r=n.target.closest("[data-k]");r&&(n.preventDefault(),this.flashKey(r.dataset.k),this.onKey&&this.onKey(r.dataset.k))},this.brightness=1,this.opacity=1,this.visible=!1,this.grade=!0,this.chatPhotoUrl="./media/photo-placeholder.jpg"}showKeyboard(t){this.el.classList.toggle("kb-on",!!t),t||this.setKeyboardText("")}setKeyboardText(t){if(!this.kbText)return;let e=String(t||"");this.kbText.textContent=e,this.kbText.classList.toggle("has",e.length>0),this.kbText.dataset.len=String(e.length)}flashKey(t){if(!t)return;let e=String(t).toLowerCase(),o=this.el.querySelectorAll("[data-k]");for(let i of o)if(i.dataset.k===e){i.classList.add("down"),clearTimeout(i._t),i._t=setTimeout(()=>i.classList.remove("down"),110);return}}chatAdd({text:t="",mine:e=!1,typing:o=!1}={}){let i=document.createElement("div");return i.className="chat-bubble"+(e?" mine":"")+(o?" typing":""),o?i.innerHTML="<i></i><i></i><i></i>":i.textContent=t,this.chatEl.appendChild(i),this.chatEl.scrollTop=this.chatEl.scrollHeight,i}chatAddPhoto(t,{mine:e=!0}={}){let o=document.createElement("div");o.className="chat-bubble photo"+(e?" mine":"");let i=document.createElement("img");return i.alt="\u7167\u7247",i.src=t||this.chatPhotoUrl||"./media/photo-placeholder.jpg",o.appendChild(i),this.chatEl.appendChild(o),this.el.classList.add("chat-on"),this.chatEl.scrollTop=this.chatEl.scrollHeight,o}chatShow(t,e=!0){t&&(t.classList.toggle("on",!!e),e&&(this.chatEl.scrollTop=this.chatEl.scrollHeight))}chatSetText(t,e){t&&(t.classList.remove("typing"),t.textContent=e,t.classList.add("on"),this.chatEl.scrollTop=this.chatEl.scrollHeight)}chatHideAll(){for(let t of this.chatEl.querySelectorAll(".chat-bubble"))t.classList.remove("on")}setGrade(t){this.grade=!!t,this.el.classList.toggle("graded",this.grade)}setPhoto(t){if(!t)return Promise.resolve(!1);let e=this._photoToken=(this._photoToken||0)+1;return new Promise(o=>{let i=new Image;i.decoding="async",i.onload=()=>{if(e!==this._photoToken)return o(!1);this.img.src=t,this.imgGlow&&(this.imgGlow.src=t),this.chatPhotoUrl=t;for(let n of this.el.querySelectorAll(".chat-bubble.photo img"))n.src=t;this.el.classList.add("has-photo"),o(!0)},i.onerror=()=>{console.warn("[screen] photo \u89E3\u7801\u5931\u8D25\uFF0C\u4FDD\u7559\u5360\u4F4D\u56FE"),o(!1)},i.src=t})}setCaption(t){this.caption.textContent=t||""}update(t,e,o,i){let n=this.w/2,r=this.h/2,a=[[-n,r,6e-4],[n,r,6e-4],[n,-r,6e-4],[-n,-r,6e-4]],c=.074,h=.152,u=[[-c/2,h/2,2e-4],[c/2,h/2,2e-4],[c/2,-h/2,2e-4],[-c/2,-h/2,2e-4]],l=[],d=[];for(let b of a){let w=bo(i,b),F=t.project(w,e,o);if(F.behind)return this.hide(),!1;l.push([F.x,F.y])}for(let b of u){let w=bo(i,b),F=t.project(w,e,o);if(F.behind)return this.hide(),!1;d.push([F.x,F.y])}let p=ae(this.cssW,this.cssH,l),y=ae(this.bodyW,this.bodyH,d);if(!p||!y)return this.hide(),!1;this.bodyEl.style.display="",this.bodyEl.style.transform=`matrix3d(${y[0]},${y[3]},0,${y[6]},${y[1]},${y[4]},0,${y[7]},0,0,1,0,${y[2]},${y[5]},0,1)`,this.bodyEl.style.opacity=String(Math.max(0,Math.min(1,this.bodyOpacity))),this.el.style.display="",this.el.style.transform=`matrix3d(${p[0]},${p[3]},0,${p[6]},${p[1]},${p[4]},0,${p[7]},0,0,1,0,${p[2]},${p[5]},0,1)`,this.el.style.filter=`brightness(${this.brightness.toFixed(3)})`,this.el.style.opacity=String(this.opacity),this.visible=!0;let m=Math.max(0,1-Math.abs(t.yaw)*0);return this.glare.style.opacity=String(.75+.25*m),!0}hide(){this.el.style.display!=="none"&&(this.el.style.display="none"),this.bodyEl&&(this.bodyEl.style.display="none"),this.visible=!1}setBodyOpacity(t){this.bodyOpacity=Math.max(0,Math.min(1,t)),this.bodyEl&&(this.bodyEl.style.opacity=String(this.bodyOpacity))}};var g={w:.0736,h:.152,t:.008,r:.0105},q={w:.0687,h:.1488,cy:0};function Xt(s,t,e,o,i){let n=Math.abs(s)-e/2+i,r=Math.abs(t)-o/2+i;return Math.hypot(Math.max(n,0),Math.max(r,0))+Math.min(Math.max(n,r),0)-i}var gt=(s,t,e,o,i)=>Xt(s,t,e,o,i)<0,ps=(s,t,e,o,i,n)=>{let r=Xt(s,t,e,o,i);return r<0&&r>-n};function Oe(s){let t=s|0;return()=>{t|=0,t=t+1831565813|0;let e=Math.imul(t^t>>>15,1|t);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function ms(){let s=Oe(20261112),t=[],e=(C,S,D,P,O,k,U)=>{t.push([C,S,D,P,O,k,U])},o=[.045,.044,.048],i=[.6,.578,.548],n=[.415,.398,.376],r=[.735,.712,.678],a=16e3;for(let C=0;C<a*4;C++){let S=(s()-.5)*g.w,D=(s()-.5)*g.h;if(!gt(S,D,g.w,g.h,g.r))continue;let P=S,O=D-q.cy;if(gt(P,O,q.w,q.h,.006))continue;let v=Xt(S,D,g.w,g.h,g.r)>-.0017,x=.85+s()*.3;if(v)e(S,D,g.t/2+4e-5,r[0]*x,r[1]*x,r[2]*x,1);else{let T=[.085,.084,.09];e(S,D,g.t/2,T[0]*x,T[1]*x,T[2]*x,1)}}let c=9e3;for(let C=0;C<c*2;C++){let S=(s()-.5)*g.w,D=(s()-.5)*g.h;if(!gt(S,D,g.w,g.h,g.r))continue;let P=.82+s()*.36;e(S,D,-g.t/2,i[0]*P,i[1]*P,i[2]*P,1)}let h=7e3;for(let C=0;C<h;C++){let S=(s()-.5)*(g.w+.002),D=(s()-.5)*(g.h+.002);if(!ps(S,D,g.w,g.h,g.r,.0016))continue;let P=(s()-.5)*g.t,O=.9+s()*.25;e(S,D,P,r[0]*O,r[1]*O,r[2]*O,1)}let u=.0285,l=.0285,d=-.0165,p=.052;for(let C=0;C<2600;C++){let S=d+(s()-.5)*u,D=p+(s()-.5)*l;if(!gt(S-d,D-p,u,l,.008))continue;let P=-g.t/2-.0011+(s()-.5)*4e-4,O=.85+s()*.3;e(S,D,P,.115*O,.112*O,.118*O,1)}for(let[C,S]of[[-.0042,0],[.0042,0]])for(let D=0;D<900;D++){let P=s()*Math.PI*2,O=.0055+(s()-.5)*.0012,k=d+C+Math.cos(P)*O,U=p+S+Math.sin(P)*O,v=-g.t/2-.0019,x=.45+s()*.35;e(k,U,v,.075*x,.078*x,.09*x,1)}for(let C=0;C<420;C++){let S=(s()-.5)*.01,D=g.h/2-.0105;e(S,D+(s()-.5)*.0012,g.t/2+5e-5,.03,.03,.034,1)}let y=t.length,m=new ArrayBuffer(y*16),b=new Float32Array(m),w=new Uint8Array(m),F=new Float32Array(y),R=se(62e-5),z=0;for(let C=0;C<y;C++){let S=t[C];b[z*4+0]=S[0],b[z*4+1]=S[1],b[z*4+2]=S[2],w[z*16+12]=Math.round(S[3]*255),w[z*16+13]=Math.round(S[4]*255),w[z*16+14]=Math.round(S[5]*255),w[z*16+15]=R,F[z]=s(),z++}return{buffer:m,count:y,rand:F}}function Mt(s,t,e,o){let i=s/2,n=t/2,r=i-e,a=n-e,c=[],h=(l,d,p,y)=>{let m=Math.hypot(p-l,y-d),b=Math.max(1,Math.round(m/o));for(let w=0;w<b;w++){let F=w/b;c.push([l+(p-l)*F,d+(y-d)*F])}},u=(l,d,p)=>{let y=Math.PI/2*e,m=Math.max(2,Math.round(y/o));for(let b=0;b<m;b++)c.push([l+Math.cos(p+b/m*Math.PI/2)*e,d+Math.sin(p+b/m*Math.PI/2)*e])};return h(-r,n,r,n),u(r,a,0),h(i,a,i,-a),u(r,-a,-Math.PI/2),h(r,-n,-r,-n),u(-r,-a,Math.PI),h(-i,-a,-i,a),u(-r,a,Math.PI/2),c}function xs(s=.85,t=1){let e=Oe(88112233),o=[],i=(x,T,A,B,_,H,$)=>o.push([x,T,A,B,_,H,$]),n=(x,T=1)=>[x[0]*s*T,x[1]*s*T,x[2]*s*T],r=n([.86,.83,.78]),a=n([1.02,.99,.93]),c=n([.09,.09,.1]),h=n([.9,.88,.84]),u=n([.13,.13,.14]),l=n([.05,.05,.06]),d=.00105,p=.0016/Math.max(.4,t),y=Mt(g.w,g.h,g.r,p);for(let[x,T]of y)i(x,T,g.t/2+2e-5,r[0]*.22,r[1]*.22,r[2]*.22,d*.62);let m=Mt(g.w-.0012,g.h-.0012,Math.max(.003,g.r-.0012),p);for(let[x,T]of m)i(x,T,g.t/2-4e-4,...n([.52,.5,.47]),d*.7);let b=Mt(q.w,q.h,.0075,p*.8);for(let[x,T]of b)i(x,T+q.cy,g.t/2+2e-5,...c,d*.7);let w=Mt(q.w+9e-4,q.h+9e-4,.008,p*.8);for(let[x,T]of w)i(x,T+q.cy,g.t/2+4e-5,...n([.34,.33,.31]),d*.5);let F=[{inset:7e-4,col:[.36,.35,.34],k:.8},{inset:.0016,col:[.24,.23,.24],k:.75}];for(let x of F){let T=g.w-x.inset*2,A=g.h-x.inset*2,B=Math.max(.003,g.r-x.inset),_=Mt(T,A,B,.0014/Math.max(.4,t));for(let[H,$]of _){let tt=.85+e()*.3;i(H,$,g.t/2,...n([x.col[0]*tt,x.col[1]*tt,x.col[2]*tt]),d*x.k)}}let R=Math.round(110*t);for(let x=0;x<R*3;x++){let T=(e()-.5)*g.w,A=(e()-.5)*g.h;if(!gt(T,A,g.w,g.h,g.r)||gt(T,A-q.cy,q.w,q.h,.0075))continue;let B=.7+e()*.6;i(T,A,g.t/2,...n([.3*B,.29*B,.28*B]),d*.7)}let z=g.w/2,C=(x,T,A)=>{let B=Math.max(3,Math.round(A/.0016));for(let _=0;_<B;_++){let H=T-A/2+(_+.5)/B*A;i(x*(z+25e-5),H,g.t/2-6e-4,...a,d*.85),i(x*(z+25e-5),H,-g.t/2+6e-4,...r,d*.8)}};C(1,.02,.011),C(1,.004,.011),C(1,-.03,.009),C(-1,.026,.006);for(let x=0;x<26;x++){let T=-.005+x/25*.01;i(T,g.h/2-.0085,g.t/2+5e-5,...c,d*.7)}let S=o.length,D=new ArrayBuffer(S*16),P=new Float32Array(D),O=new Uint8Array(D),k=new Float32Array(S),U=se(d),v=0;for(let x=0;x<S;x++){let T=o[x];P[v*4+0]=T[0],P[v*4+1]=T[1],P[v*4+2]=T[2],O[v*16+12]=Math.max(0,Math.min(255,Math.round(T[3]*255))),O[v*16+13]=Math.max(0,Math.min(255,Math.round(T[4]*255))),O[v*16+14]=Math.max(0,Math.min(255,Math.round(T[5]*255))),O[v*16+15]=U,k[v]=e(),v++}return{buffer:D,count:S,rand:k}}var It=[0,-.305,.952],ze=(()=>{let s=[-.55,.72,.42],t=Math.hypot(s[0],s[1],s[2]);return[s[0]/t,s[1]/t,s[2]/t]})();function vs(s,t,e,o,i){let n=e/2-i,r=o/2-i,a=Math.abs(s)-n,c=Math.abs(t)-r;if(a>0&&c>0){let h=Math.hypot(a,c)||1;return[Math.sign(s)*a/h,Math.sign(t)*c/h,0]}return a>0?[Math.sign(s),0,0]:c>0?[0,Math.sign(t),0]:[0,0,0]}var _e=1.45,Le=1;function ys(s,t,e=1){let o=Math.max(0,s[0]*ze[0]+s[1]*ze[1]+s[2]*ze[2]),i=Math.max(0,s[1]),n=(.58+.5*o+.18*i)*e;return[Math.min(1,t[0]*n),Math.min(1,t[1]*n),Math.min(1,t[2]*n)]}function bs(s){let t=Math.abs(s[0]*It[0]+s[1]*It[1]+s[2]*It[2]);return Math.pow(1-Math.min(1,t),2.4)}function gs(s=1,t=1){let e=Oe(20261113),o=[],i=(k,U,v,x,T,A,B)=>o.push([k,U,v,x*s,T*s,A*s,B]),n=[.62,.6,.56],r=[.28,.27,.25],a=[.055,.055,.062],c=8e-4,h=8e-4/Math.max(.4,t),u=(k,U,v,x,T,A=1,B=.05)=>{let _=bs(x),H=ys(x,T,A*(1+(Le-1)*_)),$=1+(e()-.5)*2*B,tt=c*(1+(_e-1)*_);i(k,U,v,H[0]*$,H[1]*$,H[2]*$,tt)},l=g.w/2,d=g.h/2,p=()=>(e()-.5)*h*.6,y=()=>(e()-.5)*h*.6;for(let k=-d+h/2;k<d;k+=h)for(let U=-l+h/2;U<l;U+=h){let v=U+p(),x=k+y();if(!gt(v,x,g.w,g.h,g.r)||gt(v,x-q.cy,q.w,q.h,.0075))continue;let A=Xt(v,x,g.w,g.h,g.r)>-8e-4;u(v,x,g.t/2+2e-5,[0,0,1],A?n:a,A?.55:.95,.04)}let m=Mt(g.w,g.h,g.r,h),b=5;for(let[k,U]of m){let v=vs(k,U,g.w,g.h,g.r);if(!(!v[0]&&!v[1]))for(let x=0;x<b;x++){let T=-g.t/2+x/(b-1)*g.t+(e()-.5)*g.t*.03;u(k,U,T,v,r,1,.06)}}let w=Mt(q.w+4e-4,q.h+4e-4,.0077,h*.9);for(let[k,U]of w)u(k,U+q.cy,g.t/2+3e-5,[0,0,1],a,.8,.03);let F=g.w/2,R=(k,U,v)=>{for(let x=U-v/2;x<=U+v/2;x+=h*.9)for(let T=0;T<5;T++){let A=-g.t/2+T/4*g.t;u(k*(F+35e-5),x,A,[k,0,0],n,1.05,.03)}};R(1,.019,.01),R(1,.003,.01),R(1,-.03,.008),R(-1,.026,.005);for(let k=-.005;k<=.005;k+=7e-4)u(k,g.h/2-.0085,g.t/2+5e-5,[0,0,1],[.03,.03,.035],1,.02);let z=o.length,C=new ArrayBuffer(z*16),S=new Float32Array(C),D=new Uint8Array(C),P=new Float32Array(z),O=0;for(let k=0;k<z;k++){let U=o[k];S[O*4+0]=U[0],S[O*4+1]=U[1],S[O*4+2]=U[2],D[O*16+12]=Math.max(0,Math.min(255,Math.round(U[3]*255))),D[O*16+13]=Math.max(0,Math.min(255,Math.round(U[4]*255))),D[O*16+14]=Math.max(0,Math.min(255,Math.round(U[5]*255))),D[O*16+15]=se(U[6]),P[O]=e(),O++}return{buffer:C,count:z,rand:P}}var ue=class{constructor(t,e,o={}){let i=o.style||"shaded";this.camera=e,this.dist=o.dist??.265,this.low=o.low??-.02,this.tilt=o.tilt??.32,_e=o.rimSize??1.45,Le=o.rimGain??1.06;{let{fwd:r,up:a}=e.basis(),c=[-r[0]+a[0]*this.tilt,-r[1]+a[1]*this.tilt,-r[2]+a[2]*this.tilt],h=Math.hypot(c[0],c[1],c[2])||1;c=c.map(y=>y/h);let u=[a[1]*c[2]-a[2]*c[1],a[2]*c[0]-a[0]*c[2],a[0]*c[1]-a[1]*c[0]],l=Math.hypot(u[0],u[1],u[2])||1;u=u.map(y=>y/l);let d=[c[1]*u[2]-c[2]*u[1],c[2]*u[0]-c[0]*u[2],c[0]*u[1]-c[1]*u[0]],p=[-r[0],-r[1],-r[2]];It=[p[0]*u[0]+p[1]*u[1]+p[2]*u[2],p[0]*d[0]+p[1]*d[1]+p[2]*d[2],p[0]*c[0]+p[1]*c[1]+p[2]*c[2]]}let n=i==="noise"?ms():i==="structured"?xs(o.dim??.85,o.density??1):gs(o.dim??1,o.density??1);this.style=i,this.spacing=8e-4,this.dotRatio=i==="shaded"?1.35:0,this.raw=n.buffer,this.rawCount=n.count,this.cloud=new Ft(t,{buffer:n.buffer,count:n.count,rand:n.rand,isPhone:!0}),this.camera=e,this.drop=0,this.dissolve=0,this.shake=0,this.offset=[0,0,0],this.model=new Float32Array(16),this.dist=o.dist??.265,this.low=o.low??-.02,this.tilt=o.tilt??.32,this._updateModel()}center(){let{fwd:t,up:e}=this.camera.basis(),o=this.camera.pos;return[o[0]+t[0]*this.dist+e[0]*this.low,o[1]+t[1]*this.dist+e[1]*this.low,o[2]+t[2]*this.dist+e[2]*this.low]}axes(){let{fwd:t,up:e}=this.camera.basis(),o=[-t[0]+e[0]*this.tilt,-t[1]+e[1]*this.tilt,-t[2]+e[2]*this.tilt],i=Math.hypot(...o)||1;o=o.map(c=>c/i);let n=[e[1]*o[2]-e[2]*o[1],e[2]*o[0]-e[0]*o[2],e[0]*o[1]-e[1]*o[0]],r=Math.hypot(...n)||1;n=n.map(c=>c/r);let a=[o[1]*n[2]-o[2]*n[1],o[2]*n[0]-o[0]*n[2],o[0]*n[1]-o[1]*n[0]];return{x:n,y:a,n:o}}_updateModel(){let{x:t,y:e,n:o}=this.axes(),i=this.center(),{up:n}=this.camera.basis(),r=this.drop*.2,a=this.camera.basis().fwd,c=this.drop*.055,h=this.shake,u=Math.sin(h*90)*.35+Math.sin(h*37)*.65,l=i[0]-n[0]*r+a[0]*c+t[0]*h*u*.004,d=i[1]-n[1]*r+a[1]*c+e[1]*h*u*.004,p=i[2]-n[2]*r+a[2]*c+t[2]*h*u*.004,y=this.drop*.42,m=Math.cos(y),b=Math.sin(y),w=[e[0]*m+o[0]*b,e[1]*m+o[1]*b,e[2]*m+o[2]*b],F=[o[0]*m-e[0]*b,o[1]*m-e[1]*b,o[2]*m-e[2]*b],R=this.model;R[0]=t[0],R[1]=t[1],R[2]=t[2],R[3]=0,R[4]=w[0],R[5]=w[1],R[6]=w[2],R[7]=0,R[8]=F[0],R[9]=F[1],R[10]=F[2],R[11]=0,R[12]=l,R[13]=d,R[14]=p,R[15]=1}update(t,e){this.shake=Math.max(0,this.shake-t*2.2),this._updateModel()}stats(t,e,{dpr:o=1,sizeMul:i=1.12}={}){let n=new Float32Array(this.raw),r=new Uint8Array(this.raw),a=this.model,c=t.focal(e),h=e*16/9,u=v=>Math.exp(-7.824046+(v&127)/126*5.703782),l=-1/0,d=0,p=0,y=0,m=0,b=0,w=1/0,F=-1/0,R=0,z=0,C=1/0,S=-1/0,D=0,P=[],O=[];for(let v=0,x=0;v<n.length;v+=4,x++){let T=n[v],A=n[v+1],B=n[v+2],_=Xt(T,A,g.w,g.h,g.r);Math.abs(T)>d&&(d=Math.abs(T)),Math.abs(A)>p&&(p=Math.abs(A)),Math.abs(B)>y&&(y=Math.abs(B)),Math.abs(T)>g.w/2+6e-4&&m++,_>l&&(l=_),_>.001&&b++;let H=a[0]*T+a[4]*A+a[8]*B+a[12],$=a[1]*T+a[5]*A+a[9]*B+a[13],tt=a[2]*T+a[6]*A+a[10]*B+a[14],dt=t.project([H,$,tt],h,e);if(dt.behind)continue;let kt=c*u(r[x*16+15])/dt.z,mt;this.dotRatio>0?mt=Math.min(Math.max(kt*3,kt*1.1),kt*this.dotRatio):mt=Math.min(Math.max(c*u(r[x*16+15])*2.6/dt.z,1),8),mt*=i*o*(this.style==="shaded"?1:.46);let Ae=c*this.spacing/dt.z,xt=mt/Ae;xt<w&&(w=xt),xt>F&&(F=xt),R+=xt,z++,mt<C&&(C=mt),mt>S&&(S=mt),D+=mt,P.push(xt),xt>1.4&&O.length<6&&O.push({local:[T,A,B].map(Ut=>+Ut.toFixed(4)),code:r[x*16+15],ratio:+xt.toFixed(3)})}let k={};for(let v of P){let x=v.toFixed(2);k[x]=(k[x]||0)+1}P.sort((v,x)=>v-x);let U=v=>P[Math.min(P.length-1,Math.floor(v*P.length))]||0;return{count:this.rawCount,maxOutsideBody_mm:+(l*1e3).toFixed(3),pointsOutside1mm:b,maxAbsX_mm:+(d*1e3).toFixed(2),maxAbsY_mm:+(p*1e3).toFixed(2),maxAbsZ_mm:+(y*1e3).toFixed(2),pointsBeyondBodyX:m,pointSizePx:{min:+C.toFixed(2),max:+S.toFixed(2),mean:+(D/z).toFixed(2)},sizeOverSpacing:{min:+w.toFixed(3),p50:+U(.5).toFixed(3),p95:+U(.95).toFixed(3),max:+F.toFixed(3)},spacing_mm:this.spacing*1e3,dotRatio:this.dotRatio,rimSize:_e,rimGain:Le,viewLocal:It.map(v=>+v.toFixed(3)),ratioHistogram:k,bigSample:O}}draw(t){this.dissolve>=1||this.cloud.draw({...t,model:this.model,dissolve:this.dissolve,drift:0,wind:0,sizeMul:this.style==="shaded"?1:t.sizeMul,sizeScale:this.style==="shaded"?1:this.style==="noise"?.34:.46,dotRatio:this.style==="shaded"?1.35:0})}};var Dt={origin:[-16,-.5,-23],size:[72,20,54],pitch:.5},[at,wt,Et]=Dt.size,he=(s,t,e)=>s+at*(t+wt*e);function go(s){let t=new Float32Array(s),e=new Uint8Array(s),o=new Float32Array(at*wt*Et),i=new Float32Array(at*Et),n=new Uint32Array(at*Et);for(let a=0;a<t.length;a+=4){let c=Math.floor((t[a]+16)*2),h=t[a+1],u=Math.floor((h+.5)*2),l=Math.floor((t[a+2]+23)*2);if(c<0||c>=at||l<0||l>=Et||u<0||u>=wt)continue;let d=a*4,p=e[d+12],y=e[d+13],m=e[d+14],b=e[d+15];if(h>-.42&&h<.1&&(i[c+at*l]+=(.213*p+.715*y+.072*m)/255,n[c+at*l]++),h<.28||m>y*1.05||Math.min(p,y,m)>196)continue;let w=h>1.35&&y>m*1.1&&y>p*.56,F=p>y*.97&&y>m*.94&&p<156;(w||F)&&(o[he(c,u,l)]+=b&128?2:1)}let r=new Float32Array(o.length);for(let a=1;a<Et-1;a++)for(let c=1;c<wt-1;c++)for(let h=1;h<at-1;h++){let u=he(h,c,a),l=o[u-at]+o[u+at]+o[u-1]+o[u+1]+o[u-at*wt]+o[u+at*wt];l>12&&(r[u]=Math.min(1,Math.log1p(o[u])*.16)*Math.min(1,l/80))}return{density:r,floor:i,counts:n}}function wo(s,t){let e=new Uint8Array(s.length);for(let o=0;o<Et;o++)for(let i=0;i<wt;i++)for(let n=0;n<at;n++){let r=0;for(let a=.55;a<38;a++){let c=Math.round(n+t[0]*a),h=Math.round(i+t[1]*a),u=Math.round(o+t[2]*a);if(c<0||c>=at||h>=wt||u<0||u>=Et||(r+=s[he(c,h,u)]*.53,r>5))break}e[he(n,i,o)]=Math.round(255*Math.exp(-r))}return e}var To=-54*Math.PI/180,Be=31*Math.PI/180,He=[Math.cos(To)*Math.cos(Be),Math.sin(Be),Math.sin(To)*Math.cos(Be)],ws=`#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUv;
out vec2 uv;
void main(){uv=aUv;gl_Position=vec4(aPos,0.,1.);}`,Ts=`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 color;
uniform sampler3D field;
uniform sampler2D depth;
uniform vec3 eye,rightAxis,upAxis,forwardAxis,origin,extent;
uniform vec2 lens;
uniform float amount;
void main(){
  vec3 ray=forwardAxis+(uv.x-.5)*lens.x*rightAxis+(uv.y-.5)*lens.y*upAxis;
  float range=min(23.,texture(depth,uv).r*239.9+.1);
  float stepSize=range/24.;
  float scattering=0.;
  for(int step=0;step<24;step++){
    float distance=(float(step)+.5)*stepSize;
    vec3 pos=eye+ray*distance;
    vec3 coord=(pos-origin)/extent;
    float direct=texture(field,clamp(coord,0.,1.)).r;
    float mist=exp(-max(0.,pos.y-.4)*.28);
    scattering+=exp(-distance*.077)*stepSize*mist*(.0018+.015*direct*direct);
  }
  color=vec4(vec3(1.,.95,.84)*scattering*amount,1.);
}`,le=class{constructor(t,e,o,i){this.gl=t,this.vao=e,this.rt=new nt(t,2,2,{hdr:!!o.hdr}),this.prog=et(t,ws,Ts),this.u=ot(t,this.prog,["field","depth","eye","rightAxis","upAxis","forwardAxis","origin","extent","lens","amount"]);let n=wo(go(i).density,He);this.field=t.createTexture(),t.bindTexture(t.TEXTURE_3D,this.field),t.texImage3D(t.TEXTURE_3D,0,t.R8,...Dt.size,0,t.RED,t.UNSIGNED_BYTE,n);for(let r of[t.TEXTURE_WRAP_S,t.TEXTURE_WRAP_T,t.TEXTURE_WRAP_R])t.texParameteri(t.TEXTURE_3D,r,t.CLAMP_TO_EDGE);for(let r of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_3D,r,t.LINEAR)}resize(t,e){this.rt.resize(Math.max(1,t>>1),Math.max(1,e>>1))}render(t,e,o,i,n){let r=this.gl,a=this.u,{right:c,up:h,fwd:u}=t.basis();return this.rt.bind(),r.disable(r.DEPTH_TEST),r.disable(r.BLEND),r.useProgram(this.prog),r.activeTexture(r.TEXTURE0),r.bindTexture(r.TEXTURE_3D,this.field),r.uniform1i(a.field,0),r.activeTexture(r.TEXTURE1),r.bindTexture(r.TEXTURE_2D,i),r.uniform1i(a.depth,1),r.uniform3fv(a.eye,t.pos),r.uniform3fv(a.rightAxis,c),r.uniform3fv(a.upAxis,h),r.uniform3fv(a.forwardAxis,u),r.uniform3fv(a.origin,Dt.origin),r.uniform3fv(a.extent,Dt.size.map(l=>l*Dt.pitch)),r.uniform2f(a.lens,e/t.focal(o),o/t.focal(o)),r.uniform1f(a.amount,n),pt(r,this.vao),this.rt.tex}};function Ms(s){if(s.byteLength!==21910688)throw new Error("\u4E0D\u662F\u672C\u5E55\u7684\u5B8C\u6574\u70B9\u4E91");return s}async function Mo(s){let t=document.querySelector("#pickText"),e=document.querySelector("#pickPct"),o=document.querySelector("#localPick"),i=document.querySelector("#pointFile"),n=h=>new Promise(u=>{t.textContent=h+"\u3000\u8BF7\u9009\u62E9\u672C\u76EE\u5F55\u7684 points.bin",e.textContent="",o.hidden=!1,i.onchange=async()=>{let l=i.files[0];if(l)try{if(l.size!==21910688)throw new Error("\u6587\u4EF6\u5927\u5C0F\u4E0D\u7B26");let d=Ms(await l.arrayBuffer());i.onchange=null,o.hidden=!0,u(d)}catch(d){t.textContent=d.message+"\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9 points.bin",i.value=""}}});if(location.protocol==="file:")return n("\u672C\u5730\u8BD5\u73A9");let r=new AbortController,a,c=()=>{clearTimeout(a),a=setTimeout(()=>r.abort(),2e4)};c();try{let h=await fetch("./points.bin",{signal:r.signal});if(!h.ok)throw new Error("HTTP "+h.status);let u=h.body.getReader(),l=new Uint8Array(21910688),d=0;for(;;){let{done:p,value:y}=await u.read();if(p)break;l.set(y,d),d+=y.length,e.textContent=Math.floor(100*d/21910688)+"%",s(Math.min(.99,d/21910688)),c()}if(d!==21910688)throw new Error("\u70B9\u4E91\u4F20\u8F93\u4E0D\u5B8C\u6574");return l.buffer}catch(h){return r.abort(),n(h.name==="AbortError"?"\u4E0B\u8F7D\u65E0\u54CD\u5E94":h.message)}finally{clearTimeout(a)}}var fe=class{constructor({el:t,input:e,hintEl:o,camera:i,onSend:n,onTyping:r}){this.el=t,this.input=e,this.hintEl=o,this.camera=i,this.onSend=n,this.onTyping=r,this.anchor=[0,0,0],this.active=!1,this.sent=!1,this.composing=!1,this._lastTyping=0,this._bind()}_bind(){let t=this.input;t.addEventListener("input",()=>{t.classList.toggle("has",t.value.length>0);let e=performance.now();e-this._lastTyping>30&&(this._lastTyping=e,Z(J.TYPING,{count:t.value.length}),this.onTyping&&this.onTyping(t.value))}),t.addEventListener("compositionstart",()=>{this.composing=!0}),t.addEventListener("compositionend",()=>{this.composing=!1}),t.addEventListener("keydown",e=>{e.key==="Enter"&&(this.composing||e.isComposing||(e.preventDefault(),this.commit()))}),this._windowKey=e=>{!this.active||this.sent||document.activeElement!==t&&(e.metaKey||e.ctrlKey||e.altKey||(t.focus(),e.key.length===1?(t.value+=e.key,t.dispatchEvent(new Event("input",{bubbles:!0})),e.preventDefault()):e.key==="Enter"&&(e.preventDefault(),this.commit())))},window.addEventListener("keydown",this._windowKey)}setAnchor(t){this.anchor=t.slice()}show(){this.active=!0,this.el.setAttribute("aria-hidden","false"),this.el.classList.add("on"),this.el.classList.remove("done"),this.input.disabled=!1,setTimeout(()=>this.focus(),40)}focus(){if(!(!this.active||this.sent))try{this.input.focus({preventScroll:!0})}catch{}}hide(){this.active=!1,this.el.setAttribute("aria-hidden","true"),this.el.classList.remove("on"),this.el.classList.add("done");try{this.input.blur()}catch{}}commit(){if(!this.active||this.sent)return;let t=this.input.value.trim();t&&(this.sent=!0,this.input.disabled=!0,Z(J.SEND,{text:t}),this.onSend&&this.onSend(t))}update(t,e){let o=this.camera.project(this.anchor,t,e);if(o.behind){this.el.style.display="none";return}this.el.style.display="";let i=e/720*(.32/Math.max(.12,o.z));this.el.style.left=o.x.toFixed(1)+"px",this.el.style.top=o.y.toFixed(1)+"px",this.el.style.transform=`translate(-50%, -50%) scale(${i.toFixed(4)})`}};var qe=.2,Ie=Math.hypot(1,qe),Xe=[1/Ie,0,qe/Ie],ct=(s,t,e=0)=>[-3.2+qe*s+Xe[0]*e,t,.796-s+Xe[2]*e],Q=(s,t,e)=>s+(t-s)*e,Ge=s=>Math.max(0,Math.min(1,s)),Es=(s,t,e,o,i)=>Q(Q(Q(s,t,i),Q(t,e,i),i),Q(Q(t,e,i),Q(e,o,i),i),i),We=(s,t)=>s.map((e,o)=>e-t[o]),Eo={arch:[.019,.7],post:[.0125,.56],respond:[.013,.58],plinth:[.0145,.5],ring:[.0075,.46],cornice:[.0075,.4],ridge:[.0065,.32]},Wt={base:[.017,.66],baseRight:[.0155,.62],springing:[.0125,.55],inner:[.009,.36],high:[.011,.44],mid:[.0095,.38],low:[.0085,.33]},As=.4,Ss=2,Fs=1.05,Ao=s=>Q(.73,1,Ge((s-1.1)/2));function So(s){let t=0;return s.map((e,o)=>(o&&(t+=Math.hypot(...We(e,s[o-1]))),{p:e,s:t}))}function Ne({side:s,offset:t,height:e,width:o,alpha:i,start:n,stations:r=[],approach:a=[]}){let c=new Set(r);for(let l=0;l<=88;l++)c.add(n*Math.pow(80/n,l/88));let h=[...c].sort((l,d)=>l-d),u=So(a.concat(h.map(l=>ct(l,e,t))));for(let l=0;l<u.length;l++){let d=h[l-a.length],p=d===void 0||!r.length?1:Ge(Math.min(...r.map(y=>Math.abs(y-d)))/.38);u[l].mobility=p*p*(3-2*p)}return{side:s,offset:t,height:e,width:o,alpha:i,samples:u,pinned:r.length}}function Ds(s,{span:t,foot:e,spring:o,stretch:i}){let n=t/2,r=Ao(t),a=As*n,c=v=>o+i*(v-o),h=c(o+a),u=n,l=i*n,d=.017*t,p=v=>{let x=Math.hypot(Math.cos(v)/u,Math.sin(v)/l);return[Math.cos(v)/u/x,Math.sin(v)/l/x]},y=v=>u*(Math.cos(v)-1)+d*(1+p(v)[0]),m=0,b=Math.PI/2;for(let v=0;v<64;v++){let x=(m+b)/2;y(x)>0?m=x:b=x}let w=(m+b)/2,F=p(w),R=[u+u*Math.cos(w),o+l*Math.sin(w)],z=[2*u-d,R[1]+d*F[1]],C=Math.atan2(-F[1],-F[0]),S=[w],D=[0,Math.PI/2,C];for(let v=0;v<=36;v++)S.push(v*Math.PI/72);for(let v=0;v<=48;v++)D.push(v*Math.PI/24);S.sort((v,x)=>v-x),D.sort((v,x)=>v-x);let P=[],O=v=>Eo[v][0]*r,k=v=>Eo[v][1];function U(v,x,T,A,B,_){let H=So(T);P.push({bay:v,part:x,samples:H,width:O(A),alpha:k(A),delay:B,duration:_,length:H[H.length-1].s})}return s.forEach((v,x)=>{let T=(_,H)=>ct(v,c(H),_),A=1.17+x*.29;for(let _ of[-1,1]){let H=_<0?0:t,$=S.map(dt=>T(n+_*n*Math.cos(dt),o+n*Math.sin(dt)));U(x,_<0?"arch-left":"arch-right",$,"arch",A,.9);let tt=_<0?[ct(v,e,H),T(H,o)]:[ct(v,e,H),T(H,o),T(H,o+a)];U(x,_<0?"post-left":"post-right",tt,_<0?"post":"respond",A-.12,.26)}for(let _ of[0,t])U(x,"foot",[ct(v-.095,e,_),ct(v+.095,e,_)],"plinth",A-.12,.24);let B=D.map(_=>ct(v,z[1]+d*Math.sin(_),z[0]+d*Math.cos(_)));U(x,"oculus",B,"ring",A+1.13,.55),P[P.length-1].circle={centre:ct(v,z[1],z[0]),radius:d}}),U(0,"ridge",s.map(v=>ct(v,c(o+n),n)),"ridge",2.06,.86),U(0,"cornice",s.map(v=>ct(v,h,t)),"cornice",2.1,.9),P}function Fo(s,t,e={}){let o=new St,i=Lt(ut.yaw);o.set({yaw:ut.yaw+X.yawOffset,pitch:X.pitch,fov:X.fov,pos:[ut.pos[0]+i[0]*X.forward-i[2]*X.sidewalk,ut.pos[1]+X.eyeH,ut.pos[2]+i[2]*X.forward+i[0]*X.sidewalk]});let n=Ge((s/t-.65)/1.05);function r(v){let x=1.5,T=45;for(let A=0;A<21;A++){let B=(x+T)/2;o.project(ct(B,0),s,t).x<v*s?x=B:T=B}return(x+T)/2}let a=r(Q(.045,.108,n)),c=r(Q(.92,.66,n)),h=(a+.35)/3.7,u=(v,x,T=0)=>ct(Q(a,c,v),x*h,T),l=Q(1.12,3.56,n),d=Q(1.3,3.65,n),p=Q(a*1.02,5.55,n),y=Array.from({length:4},(v,x)=>p+x*d/Ie),m=-.71*h,b=Q(1.24,.29,n),w=l/2,F=e.archAspect??E("archAspect",0),R=F>0?Math.max(.4,(F*l-b+m)/w):Q(Fs,Ss,n),z=Ao(l),C=[.83*h,b,-.28*h,m,-.82*h],D=[{name:"high",entry:.055},{name:"springing",entry:-.44,pinned:!0},{name:"mid",entry:-.28},{name:"base",entry:.01,pinned:!0,bearing:!0},{name:"low",entry:.105}].map(({name:v,entry:x,pinned:T,bearing:A},B)=>{let[_,H]=Wt[v],$=_*z,tt=C[B],dt=A?Math.min(a*1.21,p-.18):a*1.21,kt=ct(dt,tt),mt=ct(dt*.71,tt),Ae=.25*h,xt=dt*.36,Ut=o.pos[0]-8,Se=o.pos[0]+2;for(let Fe=0;Fe<18;Fe++){let zt=(Ut+Se)/2;o.project([zt,0,.796-xt],s,t).x<x*s?Ut=zt:Se=zt}let Zt=[[o.pos[0]-.12*h,tt,.796-Ae],[(Ut+Se)/2,tt,.796-xt],mt,kt],Wo=Array.from({length:56},(Fe,zt)=>Zt[0].map((qo,De)=>Es(qo,Zt[1][De],Zt[2][De],Zt[3][De],zt/56)));return Ne({side:"left",offset:0,height:tt,width:$,alpha:H,start:dt,approach:Wo,stations:T?y:[]})});D.push(Ne({side:"right",offset:l-Q(.2,.97,n),height:m,width:Wt.inner[0]*z,alpha:Wt.inner[1],start:1.4}),Ne({side:"right",offset:l,height:m,width:Wt.baseRight[0]*z,alpha:Wt.baseRight[1],start:1.4,stations:y}));let P=u(-.105,.04,-.42),O=u(-.105,1.19,-.42),k=u(1.39,.02,-.3),U={origin:P,up:We(O,P),along:We(k,P),thickness:Xe.map(v=>v*.51),scale:h};return{point:u,paths:D,marks:Ds(y,{span:l,foot:m,spring:b,stretch:R,gauge:z}),frost:U,scale:h,gauge:z,span:l,spring:b,foot:m,radius:w,stretch:R,stations:y}}function Do(s){let t=s.getContext("2d");if(!t)return;s.width=264,s.height=246,t.scale(2,2);let e=new Path2D("M64 88 Q54 94 43 91 L44 87 Q33 87 24 82 L28 78 Q16 73 8 62 L19 63 17 57 31 61 Q26 51 25 46 L18 28 Q31 35 40 38 L40 32 48 41 51 27 54 29 Q58 17 65 3 Q68 19 74 25 L77 21 80 39 Q91 32 99 22 L97 34 105 30 Q101 46 95 54 L104 51 102 57 121 53 Q111 67 101 73 L105 75 90 81 94 84 Q78 90 68 87 Z");t.fillStyle="rgba(255,252,239,.10)",t.fill(e),t.strokeStyle="rgba(255,253,242,.88)",t.lineWidth=.88,t.stroke(e),t.save(),t.clip(e);let o=[65,88];for(let[i,n,r]of[[8,62,10],[18,28,13],[65,3,15],[100,22,12],[121,53,10]]){let a=i-o[0],c=n-o[1],h=Math.hypot(a,c);t.beginPath(),t.moveTo(...o),t.quadraticCurveTo(o[0]+a*.55-2,o[1]+c*.38,i,n),t.strokeStyle="rgba(255,252,239,.9)",t.lineWidth=1.05,t.stroke();for(let u=1;u<10;u++){let l=u/10,d=o[0]+a*l-4*l*(1-l),p=o[1]+c*(.76*l+.24*l*l);for(let y of[-1,1]){let m=r*(.24+.8*Math.sin(Math.PI*l))*(y===1?.9:1),b=d+a*.14-y*c/h*m,w=p+c*.14+y*a/h*m;t.beginPath(),t.moveTo(d,p),t.quadraticCurveTo((d+b)/2,p+c*.09,b,w),t.strokeStyle="rgba(255,252,239,.65)",t.lineWidth=.58,t.stroke()}}}t.restore(),t.beginPath(),t.moveTo(66,86),t.bezierCurveTo(63,96,58,104,46,115),t.strokeStyle="#fffbed",t.lineWidth=1.45,t.stroke()}var Cs="http://www.w3.org/2000/svg",Rs=[["M46 10L53 19","M10 28H88","M22 46H77V77Q77 81 67 79","M22 46V81","M50 31V92"],["M11 33H89","M7 59H93","M37 12V47Q38 73 21 90","M66 11V91"],["M18 34L20 49","M33 30L25 44","M26 12V54Q26 77 9 88","M24 62L35 78","M41 18V88","M42 18H89V88","M48 45H82","M65 29Q65 63 49 72","M65 51L79 70","M42 84H88"],["M23 32Q22 45 15 51","M82 26Q77 38 68 44","M52 10Q55 66 12 89","M52 45Q60 73 89 89"]],Y=s=>document.createElementNS(Cs,s),Ps=s=>Math.min(1,Math.max(0,s)),yt=s=>{let t=Ps(s);return t*t*(3-2*t)};function ks(s,t,e,o,i,n,r){let a=i.map(h=>{let u=t.project(h,e,o);return[u.x,u.y]}),c=ae(n,r,a);c&&(s.style.transform="matrix3d("+[c[0],c[3],0,c[6],c[1],c[4],0,c[7],0,0,1,0,c[2],c[5],0,1].join(",")+")")}function Us(s,t,e,o){let i=s.length*yt((o-s.delay)/s.duration);if(i<=0){s.path.setAttribute("d","");return}let n=[];for(let c=0;c<s.samples.length;c++){let h=s.samples[c];if(h.s<=i){n.push(t(h));continue}let u=s.samples[c-1],l=(i-u.s)/(h.s-u.s);n.push(t({p:u.p.map((d,p)=>d+(h.p[p]-d)*l)}));break}let r=[],a=[];for(let c=0;c<n.length;c++){let h=n[c],u=n[Math.max(0,c-1)],l=n[Math.min(c+1,n.length-1)],d=Math.hypot(h.x-u.x,h.y-u.y)||1,p=Math.hypot(l.x-h.x,l.y-h.y)||1,y=(u.y-h.y)/d,m=(h.x-u.x)/d,b=(h.y-l.y)/p,w=(l.x-h.x)/p,F=e*s.width/(2*h.z*Math.max(.5,1+y*b+m*w)),R=(y+b)*F,z=(m+w)*F;r.push((h.x+R).toFixed(2)+" "+(h.y+z).toFixed(2)),a.push((h.x-R).toFixed(2)+" "+(h.y-z).toFixed(2))}s.path.setAttribute("d","M"+r.concat(a.reverse()).join("L")+"Z")}function zs(s,t,e){let o=!1,i=!1;for(let n=0;n<4;n++){let r=e[n],a=e[(n+1)%4],c=(a.x-r.x)*(t-r.y)-(a.y-r.y)*(s-r.x);c<0?o=!0:c>0&&(i=!0)}return!(o&&i)}var de=class{constructor(t){this.el=t,this.paper=t.querySelector("#inscription"),Do(t.querySelector(".leaf-print")),this.colophon=t.querySelector(".colophon"),this.credits=[...this.colophon.children],new ResizeObserver(()=>{this.creditBounds=null}).observe(this.colophon),this.folio=t.querySelector(".folio"),this.print=t.querySelector("#print-photo");let e=this.face=this.paper.querySelector("svg");this.footer=this.paper.querySelector("footer"),this.strokes=[];let o=0,i=Y("defs");e.append(i),this.characters=[],Rs.forEach((n,r)=>{let a=Y("mask"),c=Y("text"),h=Y("rect"),u="avenue-ink-"+r;a.id=u,a.setAttribute("maskUnits","userSpaceOnUse"),a.setAttribute("x",0),a.setAttribute("y",0),a.setAttribute("width",100),a.setAttribute("height",100);for(let d of n){let p=Y("path");p.setAttribute("d",d),p.setAttribute("pathLength","1"),p.setAttribute("stroke-width","24"),p.style.strokeDashoffset=1,a.append(p),this.strokes.push({path:p,delay:o++*.078+r*.13})}h.setAttribute("width",100),h.setAttribute("height",100),h.setAttribute("fill","white"),h.style.opacity=0,a.append(h),i.append(a),c.setAttribute("x",50),c.setAttribute("y",85),c.setAttribute("text-anchor","middle"),c.textContent="\u5E02\u4E95\u70DF\u706B"[r],c.setAttribute("mask","url(#"+u+")");let l=Y("g");l.append(c),e.append(l),this.characters.push({character:l,finish:h,delay:o*.078+r*.13+.52})}),this.strings=t.querySelector("#strings"),window.addEventListener("pointermove",n=>this.pluck(n))}pluck(t){if(this.el.hidden)return;let e=t.timeStamp,o=this.pointer;if(this.pointer=[t.clientX,t.clientY,e],!o||e-o[2]>160)return;let i=Math.hypot(t.clientX-o[0],t.clientY-o[1])/Math.max(1,e-o[2]);for(let n of this.lines??[])if(!(this.clock-(n.last??-10)<.16))for(let r=1;r<n.count;r++){let a=n.screen[r-1],c=n.screen[r],h=c.x-a.x,u=c.y-a.y,l=(w,F)=>h*(F-a.y)-u*(w-a.x),d=l(o[0],o[1]),p=l(t.clientX,t.clientY);if(d*p>0||d===p)continue;let y=d/(d-p),m=((o[0]+y*(t.clientX-o[0])-a.x)*h+(o[1]+y*(t.clientY-o[1])-a.y)*u)/(h*h+u*u||1);if(m<0||m>1)continue;if(n.side==="right"){let w=a.x+m*h,F=a.y+m*u,R=this.creditBounds;if(zs(w,F,this.titleBounds)||R&&w>=R.left&&F>=R.top&&w<=R.right&&F<=R.bottom)continue}let b=a.s+m*(c.s-a.s);n.hits.push({s:b,time:this.clock,power:Math.min(9,1+i*3)}),n.last=this.clock;break}}setPhoto(t){this.print.src=t,this.print.parentElement.hidden=!1}show(t,e,o){this.start=t,this.el.hidden=!1,this.el.querySelector("#print-reply").textContent=e,this.footer.textContent=o,Z(J.TITLE,{})}layout(t,e){this.width=t,this.height=e,this.vertical=t/e<=.82,this.paper.classList.toggle("vertical",this.vertical),this.face.setAttribute("viewBox",this.vertical?"0 0 206 202":"0 0 428 100");let o=[0,83,182,296,428];this.characters.forEach(({character:p},y)=>{let m=this.vertical?`translate(${y<2?106:0},${y%2*102})`:`translate(${o[y]},0) scale(${(o[y+1]-o[y])*.0096},1)`;p.setAttribute("transform",m)}),this.curb=Fo(t,e),this.strings.replaceChildren();let i=Y("mask"),n=Y("rect");i.id="right-curb-clearance",i.setAttribute("maskUnits","userSpaceOnUse");for(let p of[i,n])p.setAttribute("x",0),p.setAttribute("y",0),p.setAttribute("width",t),p.setAttribute("height",e);n.setAttribute("fill","white"),this.titleHole=Y("polygon"),this.creditHole=Y("rect");let r=Y("filter"),a=Y("feGaussianBlur");r.id="credit-feather",a.setAttribute("stdDeviation","4"),r.append(a),this.creditHole.setAttribute("filter","url(#credit-feather)"),i.append(n,this.titleHole,this.creditHole);let c=i.cloneNode(!1);c.id="arcade-clearance",this.ribVeil=Y("polygon"),this.ribVeil.setAttribute("fill","#898989");let h=Y("use");this.creditHole.id="curb-credit-hole",h.setAttribute("href","#curb-credit-hole"),c.append(n.cloneNode(!1),this.ribVeil,h);let u=Y("defs"),l=Y("g"),d=Y("g");u.append(r,i,c),this.strings.append(u,d),d.classList.add("arcade"),d.setAttribute("mask","url(#arcade-clearance)"),l.setAttribute("mask","url(#right-curb-clearance)"),this.creditBounds=null,this.lines=this.curb.paths.map(p=>{let y=Y("path"),m=Y("path");return m.classList.add("resonance"),y.classList.add("curb-"+p.side),(p.side==="right"?l:this.strings).append(y,m),{...p,path:y,glint:m,screen:[],hits:[],count:0}}),this.strings.append(l),this.marks=this.curb.marks.map(p=>{let y=Y("path");return d.append(y),y.classList.add("curb-mark",p.part),y.style.opacity=p.alpha,{...p,path:y}})}update(t,e,o,i){this.clock=i;let n=i-this.start;(this.width!==e||this.height!==o)&&this.layout(e,o);let r=Math.sin(n*.61)*.014,a=(m,b)=>this.curb.point(m,b+r,Math.sin(n*.41)*.012),c=this.vertical?1.11:1.21,h=this.vertical?-.96:-.91;ks(this.paper,t,e,o,[a(0,c),a(1,c),a(1,h),a(0,h)],this.vertical?218:480,this.vertical?228:160),this.titleBounds=[a(-.015,c+.035),a(1.02,c+.035),a(1.02,h-.035),a(-.015,h-.035)].map(m=>t.project(m,e,o));let u=this.titleBounds.map(({x:m,y:b})=>m.toFixed(2)+","+b.toFixed(2)).join(" ");if(this.titleHole.setAttribute("points",u),this.ribVeil.setAttribute("points",u),!this.creditBounds){let m=this.colophon.getBoundingClientRect(),b=8;this.creditBounds={left:m.left-b,top:m.top-b,right:m.right+b,bottom:m.bottom+b};for(let[w,F]of Object.entries({x:m.x-b,y:m.y-b,width:m.width+2*b,height:m.height+2*b}))this.creditHole.setAttribute(w,F)}this.frost={...this.curb.frost,lift:r*this.curb.scale,age:n},this.settled||(this.strokes.forEach(({path:m,delay:b})=>m.style.strokeDashoffset=1-yt((n-.44-b)/.49)),this.characters.forEach(({finish:m,delay:b})=>m.style.opacity=yt((n-.25-b)/.37)),this.el.style.setProperty("--ink",yt((n-.26)/.82)),this.footer.style.opacity=yt((n-2.94)/1.12),this.folio.style.opacity=yt((n-2.6)/1.55),this.folio.style.setProperty("--impress",yt((n-2.4)/1.6)*130-15+"%"),this.el.style.setProperty("--develop",yt((n-3.65)/1.55)),this.credits.forEach((m,b)=>{let w=yt((n-3.7-b*.46)/1.05);m.style.opacity=w,m.style.transform=`translateY(${(1-w)*6}px)`}),this.settled=n>5.8);let l=t.focal(o),d=t.basis(),p=t.pos,y=({p:m,s:b})=>{let w=m[0]-p[0],F=m[1]-p[1],R=m[2]-p[2],z=S=>S[0]*w+S[1]*F+S[2]*R,C=z(d.fwd);return{x:e*.5+l*z(d.right)/C,y:o*.5-l*z(d.up)/C,z:C,s:b}};this.lines.forEach((m,b)=>{m.hits=m.hits.filter(D=>i-D.time<2.3),m.screen=m.samples.map(y),m.count=1+Math.floor(yt((n-b*.075)/1.58)*(m.screen.length-1));let w=[],F=[],R=[],z=[],C=[],S=()=>{z.length>1&&R.push("M"+z.concat(C.reverse()).join("L")+"Z"),z=[],C=[]};for(let D=0;D<m.count;D++){let P=m.screen[D],O=0,k=0;for(let A of m.hits){let B=i-A.time,_=Math.abs(P.s-A.s)-B*3.8,H=Math.exp(-1.65*B-_*_/.48);O+=.01*A.power*H*Math.cos(_*6),k=Math.max(k,H*Math.min(1,A.power*.22))}O*=m.samples[D].mobility;let U=0,v=0;if(m.side==="right"){let A=m.screen[Math.max(0,D-1)],B=m.screen[Math.min(D+1,m.screen.length-1)],_=B.x-A.x,H=B.y-A.y,$=l/(P.z*(Math.hypot(_,H)||1));U=-H*$,v=_*$}let x=A=>{let B=m.side==="right"?O:O+A,_=P.z+B*d.fwd[1],H=P.x+B*(l*d.right[1]-(P.x-e*.5)*d.fwd[1])/_+U*A,$=P.y-B*(l*d.up[1]+(P.y-o*.5)*d.fwd[1])/_+v*A;return H.toFixed(1)+" "+$.toFixed(1)},T=m.width*.5;w.push(x(T)),F.push(x(-T)),k>.045?(z.push(x(T*k*1.6)),C.push(x(-T*k*1.6))):z.length&&S()}S(),m.glint.setAttribute("d",R.join("")),m.path.setAttribute("d","M"+w.concat(F.reverse()).join("L")+"Z"),m.path.style.opacity=m.alpha+.014*Math.sin(i*(2+b)+Math.sin(i*4.2+b))});for(let m of this.marks)Us(m,y,l,n)}};var pe=class{constructor(t){this.el=t,this.lines=[]}set(t){this.lines=t,this.el.textContent=t.join(`
`)}};var Tt={friend1:"\u665A\u4E0A\u5403\u591C\u5BB5\u6765\u4E0D\u6765\uFF1F",friend2:"\u600E\u4E48\u90A3\u4E48\u4E45\u6CA1\u53CD\u5E94\uFF1F",friend3:"\u884C\uFF0C\u8001\u5730\u65B9\u7B49\u4F60",replyPlaceholder:"\u76F4\u63A5\u6253\u5B57\u56DE\u590D\u2026",hint:"\u56DE\u8F66\u53D1\u9001",tap:"\u70B9\u51FB\u653E\u4E0B\u624B\u673A"},it=(s,t,e=1)=>[s[0]+t[0]*e,s[1]+t[1]*e,s[2]+t[2]*e];function Co(s){let t=s.center(),{x:e,y:o,n:i}=s.axes();return{bubble1:it(it(it(t,e,.07),o,.108),i,.03),bubble2:it(it(it(t,e,.086),o,.042),i,.065),bubble3:it(it(it(t,e,.078),o,-.024),i,.035),mine:it(it(it(t,e,-.066),o,-.026),i,.045),reply:it(it(it(t,e,.108),o,-.038),i,.03),orbFrom:[t[0]-1.6,t[1]+.15,t[2]+.9],orbCtrl:[t[0]-1.2,t[1]+1.15,t[2]-5.8],orbTo:[t[0]+7.5,t[1]+.66,t[2]-6.5]}}function Ro(s,t,e,o){let i=1-o;return[i*i*s[0]+2*i*o*t[0]+o*o*e[0],i*i*s[1]+2*i*o*t[1]+o*o*e[1],i*i*s[2]+2*i*o*t[2]+o*o*e[2]]}var G=s=>document.getElementById(s),Gt=G("c"),_s=G("pick"),Ls=G("err"),Os=G("ui"),f={phase:"idle",t:0,started:!1,paused:!1,ended:!1,auto:st.autoplay,typingAt:1/0,tapAt:1/0,clickT:null,sentText:null,events:[],orb:null,orbHidden:!1,ready:!1,assetBytes:0,frames:0,fps:0,size:[0,0],css:[1280,720],dpr:1},L={pitch:X.entryPitch,focus:K.focusEntry,dofStrength:K.dofStrength,maxCoc:K.dofMaxCoc,exposure:ht.exposure,bright:1,screenOp:1,bubbleOp:1,parYaw:0,parPitch:0,phoneDrop:0,phoneDissolve:0},ft=new ee,I,Ve,me,Rt,ve,jt,be,W,M,bt,Pt,Qt,Ye,N,je,ko=!1,ge=!1,Vt=0,$e=0;function ye(s=!1){let t=Math.max(2,document.documentElement.clientWidth||window.innerWidth||1280),e=Math.max(2,document.documentElement.clientHeight||window.innerHeight||720),o=Math.min(window.devicePixelRatio||1,K.dprMax)*K.scale,i=Math.max(2,Math.floor(t*o)),n=Math.max(2,Math.floor(e*o));!s&&i===f.size[0]&&n===f.size[1]||(f.size=[i,n],f.css=[t,e],f.dpr=o,Gt.width=i,Gt.height=n,Gt.style.width=t+"px",Gt.style.height=e+"px",Rt&&Rt.resize(i,n),jt&&jt.resize(i,n),N&&(N.fov=X.fov))}function rt(s,t){f.events.push({when:s,fn:t,done:!1})}function Bs(){for(let s of f.events)if(!s.done&&f.t>=s.when){s.done=!0;try{s.fn()}catch(t){console.error("[act3] event",t)}}f.events.length>64&&(f.events=f.events.filter(s=>!s.done))}function Uo(){N.pos=Te,N.yaw=Ho+L.parYaw,N.pitch=L.pitch+L.parPitch,N.fov=X.fov}function Yt(){f.started||(f.started=!0,f.paused=!1,f.phase="entering",f.t=0,f.events.length=0,L.pitch=X.entryPitch,L.focus=K.focusEntry,L.dofStrength=K.dofStrength*1.05,L.maxCoc=K.dofMaxCoc*1.15,L.exposure=ht.exposure*.985,L.bright=.62,L.screenOp=1,L.bubbleOp=1,L.parYaw=0,L.parPitch=0,L.phoneDrop=0,L.phoneDissolve=0,W.drop=0,W.dissolve=0,ft.clear(),ft.add(L,"bright",1,.5,lt.outCubic),Z(J.ENTER,{}),rt(.85,()=>document.body.classList.remove("white-hold")),rt(.85+V.enter,()=>{f.phase="notice",M.notice.hidden=!1,W.shake=.65,Z(J.BUZZ,{}),f.auto&&rt(f.t+.45,zo)}),ge||Ee())}function zo(){f.phase==="notice"&&(M.notice.hidden=!0,M.el.classList.add("chat-on"),Hs(),rt(f.t+V.msg2-V.enter,Ns),rt(f.t+V.input-V.enter,Is))}function Hs(){f.phase="messages",M&&M.chatShow(No,!0),Z(J.BUBBLE,{index:1})}function Ns(){M&&M.chatShow(Io,!0),W.shake=1,Z(J.BUZZ,{}),Z(J.BUBBLE,{index:2})}function Is(){f.phase="typing",f.typingAt=f.t,Pt.show(),M&&(M.showKeyboard(!0),M.setKeyboardText(""))}function Ke(s){if(f.phase!=="typing"||f.sentText!==null||!s.trim())return;f.sentText=s,f.phase="sent",Pt.hide(),M&&M.showKeyboard(!1);let t=M?M.chatAddPhoto(M.chatPhotoUrl):null,e=M?M.chatAdd({text:s,mine:!0}):bt.add({text:s,world:$t.mine,mine:!0,bob:.6});rt(f.t+.1,()=>{M&&M.chatShow(t,!0)}),rt(f.t+.18,()=>{M?M.chatShow(e,!0):bt.show(e),Z(J.SEND,{text:s})}),rt(f.t+.3,()=>M&&M.chatShow(Me,!0)),rt(f.t+V.replyDelay,Xs),rt(f.t+V.tapDelay,Ws)}function Xs(){M?M.chatSetText(Me,Tt.friend3):bt.setText(Me,Tt.friend3),W.shake=.85,Z(J.BUZZ,{}),Z(J.BUBBLE,{index:3})}function Ws(){f.phase="tap",f.tapAt=f.t,G("tapHint").classList.add("on")}function Qe(){f.phase==="tap"&&(f.phase="raise",f.clickT=f.t,M&&M.showKeyboard(!1),G("tapHint").classList.remove("on"),Z(J.PHONE_DOWN,{}),f.events=f.events.filter(s=>!s.done),ft.add(L,"pitch",X.pitch,V.raiseDur,lt.inOutCubic),ft.add(L,"focus",K.focusStreet,V.raiseDur*1.1,lt.inOutCubic),ft.add(L,"dofStrength",.0015,V.raiseDur*.9,lt.inOutCubic),ft.add(L,"maxCoc",.0022,V.raiseDur*.9,lt.inOutCubic),ft.add(L,"exposure",ht.exposure*1.045,V.raiseDur,lt.outCubic),ft.add(L,"bubbleOp",0,.9,lt.outCubic),ft.add(L,"screenOp",0,.42,lt.inCubic),ft.add(L,"bright",.18,.35,lt.inCubic),ft.add(W,"drop",1,1,lt.inCubic),rt(f.t+.15,()=>ft.add(W,"dissolve",1,1.5,lt.outCubic)),rt(f.t+.6,()=>{M?M.chatHideAll():bt&&bt.hideAll()}),rt(f.t+V.orbDelay,qs),rt(f.t+V.titleDelay,Ys),rt(f.t+V.orbDelay+V.orbDur,Vs))}function qs(){f.orb={t0:f.t,...$t},Z(J.ORB,{})}function Gs(){if(!f.orb||f.orbHidden)return;let s=uo((f.t-f.orb.t0)/V.orbDur),t=lt.inOutSine(s),e=Ro(f.orb.orbFrom,f.orb.orbCtrl,f.orb.orbTo,t),o=N.project(e,f.css[0],f.css[1]),i=G("echo");i.hidden=o.behind||o.x<-130||o.x>f.css[0]+130,i.hidden||(i.style.transform="translate("+o.x+"px,"+o.y+"px) scale("+Bt(3.6/o.z,.68,1.45)+")",i.style.opacity=String(.86+.1*Math.sin(f.t*18)+.04*Math.sin(f.t*31)))}function Vs(){f.orbHidden||(f.orbHidden=!0,G("echo").hidden=!0)}function Ys(){f.phase!=="title"&&(f.phase="title",Qt.show(f.t,f.sentText,Tt.friend3))}async function Ze(s){if(je=s,!M)return!1;let t=await M.setPhoto(s);return t&&Qt.setPhoto(s),t}function Je(s){if(f.paused)return;let t=s*V.speed;f.t+=t,ft.update(t),Bs(),js(t),W.update(t,f.t),Gs(),f.auto&&(f.phase==="typing"&&f.sentText===null&&f.t>f.typingAt+1?Ke("\u597D"):f.phase==="tap"&&f.t>f.tapAt+1&&Qe()),$s()}function js(s){if(f.started){let n=(we.x/Math.max(1,f.css[0])-.5)*2,r=(we.y/Math.max(1,f.css[1])-.5)*2;L.parYaw=Ht(L.parYaw,Bt(n,-1,1)*X.parallaxYaw,3.2,s),L.parPitch=Ht(L.parPitch,Bt(-r,-1,1)*X.parallaxPitch,3,s)}else L.parYaw=Ht(L.parYaw,0,5,s),L.parPitch=Ht(L.parPitch,0,5,s);let t=["entering","messages","typing","sent","tap"].includes(f.phase),e=t?Math.sin(f.t*.43)*.1:0,o=t?Math.sin(f.t*.61+1.2)*.14:0;Uo(),N.eyeTransition(ut.pos[1],X.eyeH,f.t);let i=f.phase==="title"?Math.sin(f.t*.45)*.009:0;N.pos=[Te[0]-L.parYaw*.024+i,N.pos[1],Te[2]],N.yaw+=e,N.pitch+=o}function $s(){let[s,t]=f.css;if(M&&f.phase==="typing"&&M.setKeyboardText(G("reply").value),M){let e=W.dissolve||0,o=Math.max(0,1-e*12);!K.phoneOn||!K.screenOn||L.screenOp*o<=.01||e>.08?M.hide():(M.brightness=Math.min(1.18,L.bright*1.1),M.opacity=L.screenOp,M.update(N,s,t,W.model),M.setBodyOpacity(Math.max(0,1-W.dissolve*5.5)))}bt&&bt.update(s,t,f.t,L.bubbleOp),f.phase==="title"&&Qt.update(N,s,t,f.t)}function At(){if(!I)return;let[s,t]=f.size,e=f.t;if(I.clearColor(0,0,0,1),I.bindFramebuffer(I.FRAMEBUFFER,null),I.viewport(0,0,s,t),s<4||t<4)return;let o=null,i=K.postOn;Rt.beginScene([0,0,0,1]),I.disable(I.BLEND),I.enable(I.DEPTH_TEST),I.depthMask(!1),I.disable(I.CULL_FACE),st.flatBg||ve.draw({camera:N,W:s,H:t,time:e}),I.depthMask(!0),I.enable(I.DEPTH_TEST),I.depthFunc(I.LESS);let n=Bo(),r={camera:N,W:s,H:t,time:e,dpr:f.dpr,sizeMul:1.12,fogOn:ht.fogOn,look:ht,drift:1,wind:1.5,pokes:n};K.sceneOn&&be.draw(r),K.phoneOn&&W.dissolve<1&&W.draw({...r,pokes:null}),i&&ht.raysOn&&jt&&(o=jt.render(N,s,t,Rt.rt.depthTex,ht.rayAmount)),_t(I),I.viewport(0,0,s,t),I.disable(I.BLEND);let a=i?{...K}:{...K,dofOn:!1,bloomOn:!1},c=i?{...ht,exposure:L.exposure}:{exposure:1,lift:0,contrast:1,saturation:1,curve:0,grain:0,vignette:0,shoulder:0,warmWhite:[1,1,1],warmTint:[0,0,0]};Rt.render(N,c,a,e,{focus:L.focus,dofStrength:L.dofStrength,maxCoc:L.maxCoc,raysTex:o,raysAmount:o?1:0,frost:f.phase==="title"?{...Qt.frost,pokes:n}:null})}function _o(s){Vt=requestAnimationFrame(_o);let t=Math.min(.05,Math.max(1e-4,(s-$e)/1e3));$e=s,Je(t),At(),f.frames++,f.frames%20===0&&Lo()}function Ee(){ge||(ge=!0,$e=performance.now(),Vt=requestAnimationFrame(_o))}function to(){ge=!1,Vt&&cancelAnimationFrame(Vt),Vt=0}function Ks(){f.paused=!0,to()}function Qs(){f.paused=!1,f.started&&Ee()}function Lo(){if(!Ye||!st.hud)return;let s={phase:f.phase,t:f.t.toFixed(2),focus:L.focus.toFixed(2),dof:L.dofStrength.toFixed(2),pitch:N.pitch.toFixed(1)};Ye.set([`act3  ${s.phase}  t=${s.t}s`,`pitch ${s.pitch}\xB0  focus ${s.focus}m  dof ${s.dof}`,`canvas ${f.size[0]}\xD7${f.size[1]}  dpr ${f.dpr.toFixed(2)}`,`points ${be?be.count.toLocaleString():"-"}`,`orb ${f.orb?"fly":"-"}  bubbles ${bt?bt.items.length:0}`])}var we={x:1280/2,y:720/2},eo=6,Ct=[],qt=new Float32Array(eo*4),Po=new Float32Array(eo),xe={x:-1e9,y:-1e9,t:-1e9};function Oo(s,t,e=1,o=!1){if(f.phase!=="title")return 0;let i=f.t,n=s-xe.x,r=t-xe.y,a=i-xe.t;if(!o&&a<.045&&Math.hypot(n,r)<14)return 0;let c=a>0?Math.hypot(n,r)/a:0,h=Math.max(.25,Math.min(1.6,e*(.55+c/2600)));for(Ct.push({x:s,y:t,t:i,amp:h,r:150});Ct.length>eo;)Ct.shift();return xe={x:s,y:t,t:i},Ct.length}function Bo(){let s=0,t=(f.size[0]||1)/Math.max(1,f.css[0]);for(let e of Ct){let o=f.t-e.t;if(o<-.01||o>2.6)continue;let i=s++;qt[i*4]=e.x*t,qt[i*4+1]=e.y*t,qt[i*4+2]=e.r*t,qt[i*4+3]=Math.max(0,o),Po[i]=e.amp}return{n:s,xyra:qt,amp:Po}}window.addEventListener("mousemove",s=>{we.x=s.clientX,we.y=s.clientY,Oo(s.clientX,s.clientY)});window.addEventListener("pointerdown",s=>{f.phase==="tap"?Qe():f.phase==="typing"&&s.target!==G("reply")&&Pt.focus()},!0);var Te=[0,0,0],Ho=0,$t=null,No,Io,Me;async function Zs(){let{gl:s,caps:t}=io(Gt);I=s,Ve=t,me=ro(I),Rt=new ne(I,me,Ve),ve=new ie(I,me),ve.sunDir=He,ve.setPalette(ht.grade==="day"?"day":ht.grade==="dusk"?"dusk":ht.grade==="paledusk"?"paledusk":"pale"),N=new St;let e=Lt(ut.yaw);Te=[ut.pos[0]+e[0]*X.forward-e[2]*X.sidewalk,ut.pos[1]+X.eyeH,ut.pos[2]+e[2]*X.forward+e[0]*X.sidewalk],Ho=ut.yaw+X.yawOffset,Uo(),ye(!0),fo(Js),po();let o=await Mo(lo);G("pickText").textContent="\u70B9\u4E91\u5C31\u7EEA \xB7 \u6B63\u5728\u51C6\u5907\u8857\u666F",G("pickPct").textContent="",await new Promise(r=>setTimeout(r,0)),jt=new le(I,me,Ve,o);let i=mo(o);be=new Ft(I,{buffer:i.buffer,count:i.count}),f.assetBytes=o.byteLength,W=new ue(I,N,{dist:vt.dist,low:vt.low,tilt:vt.tilt,style:vt.style,dim:vt.dim,density:vt.density,rimSize:vt.rimSize,rimGain:vt.rimGain}),M=new ce(Os,{w:q.w,h:q.h}),M.setGrade(co.grade),M.notice=M.el.querySelector(".notice"),M.notice.onclick=zo,Qt=new de(G("coda")),je?Ze(je):M.setPhoto("./media/photo-placeholder.jpg"),M.setCaption("\u521A\u521A \xB7 \u591C\u5E02"),M.onKey=r=>{if(f.phase!=="typing"||f.sentText!==null)return;let a=G("reply");if(r==="send"){Pt.commit();return}r==="backspace"?a.value=a.value.slice(0,-1):a.value+=r==="space"?" ":r,a.dispatchEvent(new Event("input",{bubbles:!0})),M.setKeyboardText(a.value)},window.addEventListener("keydown",r=>{!M||f.phase!=="typing"||(r.key.length===1?M.flashKey(r.key):r.key==="Backspace"?M.flashKey("backspace"):r.key==="Enter"&&M.flashKey("send"))}),M.update(N,f.css[0],f.css[1],W.model),$t=Co(W),No=M.chatAdd({text:Tt.friend1}),Io=M.chatAdd({text:Tt.friend2}),Me=M.chatAdd({typing:!0}),Pt=new fe({el:G("replybar"),input:G("reply"),hintEl:G("replyHint"),camera:N,onSend:Ke}),Pt.setAnchor($t.reply),G("replyHint").textContent=Tt.hint,G("reply").placeholder=Tt.replyPlaceholder,Ye=new pe(G("hud")),document.body.classList.toggle("hud",st.hud),ye(!0);try{Je(0)}catch(r){console.error(r)}At(),_s.style.display="none",f.ready=!0,ho(f.assetBytes),Lo();let n=Re();if(st.bench)f.auto=!0,Yt(),Kt(9.5),Ee();else if(st.shot||Number.isFinite(st.t)){f.auto=!0,Yt();let r=st.shot?Xo[st.shot]??1:st.t;Kt(r),to(),At()}else ko||!n&&!st.preloadParam||st.autoplay?setTimeout(()=>Yt(),120):At();window.addEventListener("resize",()=>ye())}function Kt(s){let t=0;for(;f.t<s&&t++<7200;)Je(1/60);At()}function Js(s,t){switch(s){case"preload":break;case"activate":if(!f.ready){ko=!0,ke(!1);break}ye(!0),At(),ke(!1),f.started?(f.paused=!1,Ee()):Yt();break;case"pause":Ks();break;case"resume":Qs();break;case"seated":break;case"photo":if(t){let e=t.dataURL||t.url||t.blobUrl||t.src;e&&Ze(e)}break;case"mute":break;case"seek":Number.isFinite(t&&t.t)&&Kt(t.t);break;default:break}}var Xo={enter:1.1,msg1:1.95,msg2:3.85,typing:4.7,sent:5.8,reply:7.1,tap:7.5,raise:9,title:15.5,end:24};window.__act3={get state(){return f},get camera(){return N},get anchors(){return $t},get params(){return{CAM:X,LOOK:ht,GFX:K,TIME:V}},advanceTo:Kt,sendText:s=>Ke(s),click:()=>Qe(),poke:(s,t,e=1)=>Oo(s,t,e,!0),pokeData:Bo,get pokeCount(){return Ct.length},setPhoto:Ze,jump(s){f.auto=!0,Yt(),Kt(Xo[s]??1),to(),At()},phoneExtent(){let s=new Float32Array(W.raw),t=f.css[0],e=f.css[1],o=1e9,i=-1e9,n=1e9,r=-1e9;for(let c=0;c<s.length;c+=4){let h=W.model,u=s[c],l=s[c+1],d=s[c+2],p=h[0]*u+h[4]*l+h[8]*d+h[12],y=h[1]*u+h[5]*l+h[9]*d+h[13],m=h[2]*u+h[6]*l+h[10]*d+h[14],b=N.project([p,y,m],t,e);b.behind||(b.x<o&&(o=b.x),b.x>i&&(i=b.x),b.y<n&&(n=b.y),b.y>r&&(r=b.y))}let a=[[-1,1,0],[1,1,0],[1,-1,0],[-1,-1,0]].map(([c,h])=>{let u=W.model,l=c*q.w/2,d=h*q.h/2,p=6e-4;return N.project([u[0]*l+u[4]*d+u[8]*p+u[12],u[1]*l+u[5]*d+u[9]*p+u[13],u[2]*l+u[6]*d+u[10]*p+u[14]],t,e)});return{count:W.rawCount,minx:o,maxx:i,miny:n,maxy:r,screenCorners:a.map(c=>[Math.round(c.x),Math.round(c.y)])}},phoneOutliers(s=8){let t=new Float32Array(W.raw),e=new Uint8Array(W.raw),o=f.css[0],i=f.css[1],n=W.model,r=[];for(let a=0,c=0;a<t.length;a+=4,c++){let h=t[a],u=t[a+1],l=t[a+2],d=N.project([n[0]*h+n[4]*u+n[8]*l+n[12],n[1]*h+n[5]*u+n[9]*l+n[13],n[2]*h+n[6]*u+n[10]*l+n[14]],o,i);if(d.behind)continue;let y=N.focal(i)*Math.exp(-7.824046+(e[c*16+15]&127)/126*5.703782)/d.z*1.35*1.12*.5;if(d.x-y<500&&(r.push({k:c,local:[h,u,l].map(m=>+m.toFixed(4)),screen:[+d.x.toFixed(1),+d.y.toFixed(1)],code:e[c*16+15],half:+y.toFixed(1)}),r.length>=s))break}return{hits:r.length,sample:r}},phoneStats(){return W.stats(N,f.size[1],{dpr:f.dpr,sizeMul:W.style==="shaded"?1:1.12})},messages:()=>Ue(),ready:()=>f.ready};Zs().catch(s=>{console.error(s),Ls.textContent="\u542F\u52A8\u5931\u8D25\uFF1A"+(s&&(s.stack||s.message)||s);let t=G("pickText");t&&(t.textContent="\u8F7D\u5165\u5931\u8D25")});})();
