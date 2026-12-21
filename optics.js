// Coordinates in CSS pixels, origin at the top left. The backdrop and
// every lens sample the same scene, including pixels outside the lens.
export const vertex = `
attribute vec2 pos;
varying vec2 uv;
void main(){uv=pos*vec2(.5,-.5)+.5;gl_Position=vec4(pos,0.,1.);}
`;
export const fragment = `
precision highp float;
varying vec2 uv;
uniform sampler2D scene;
uniform vec2 size,light;
uniform vec4 box;
uniform float time,orb,press,lit,shade,rounding;
vec3 sampleAt(vec2 p){
 vec2 v=p/size;
 v+=v*(1.-v)*(.15*sin(vec2(1.3,1.)*time*.45+v.yx*7.)+.16*(light-.5));
 v=1.-abs(1.-abs(v));
 vec3 rgb=texture2D(scene,clamp(v,0.001,0.999)).rgb;
 return rgb*(1.-.39*smoothstep(.45,.97,v.y));
}
void main(){
 vec2 P=uv*size;
 if(box.z<=0.){gl_FragColor=vec4(sampleAt(P),1.);return;}
 float radius=rounding;
 vec2 center=box.xy;
 vec2 p=(P-center)/radius;
 vec2 spread=max(box.zw/radius-1.,vec2(0.));vec2 d=p-clamp(p,-spread,spread);
 float r=length(d);
 vec2 dir=d/max(.0001,r);
 float a=atan(d.y,d.x+.00001);
 float wave=orb*(.006+.037*press)*sin(3.*a+2.6*time)*sin(time*1.65+a)*smoothstep(.55,1.,r);
 r+=wave;
 float edge=(1.-r)*radius;
 if(edge < -1.)discard;
 float rim=orb>.5?.32:.56;
 float z=clamp(1.-(1.-r)/rim,0.,1.);
 float theta=asin(z);
 float refracted=theta-asin(z/1.46);
 float offset=tan(refracted)*(.86+orb*.32);
 vec2 normal=dir*(offset+.25*orb*r);
 vec2 bend=normal*radius;
 vec2 local=light-center/size;
 vec2 q=P-bend+orb*radius*(local*.45+dir*wave*2.);
 if(orb>.5){
 float k=1.-smoothstep(.62,1.,r);
 q=P+(p*.21-dir*offset*2.95)*radius+radius*(local*.53+dir*wave*2.);
 q+=vec2(.09,.19)*radius;
 q+=k*radius*vec2(.33*sin(p.y*3.+time*.42),.18*cos(p.x*4.+time*.37));
 }
 vec2 split=bend*(.13+.024*orb);
 vec3 c=vec3(sampleAt(q-split).r,sampleAt(q).g,sampleAt(q+split).b);
 float blur=1.+(1.-orb)*2.3;
 vec3 soft=(sampleAt(q+vec2(blur,blur))+sampleAt(q-vec2(blur,blur))+sampleAt(q+vec2(blur,-blur))+sampleAt(q-vec2(blur,-blur)))*.25;
 c=mix(c,soft,.42-.31*orb);
 c=mix(c,vec3(.012,.029,.067),shade*(1.-orb*.9));
 vec2 source=normalize(vec2(-.55,-.85)+local*.95);
 float l=dot(dir,source);
 float band=pow(abs(l),5.);
 float outer=exp(-abs(edge-.85)*1.32);
 float inner=exp(-abs(edge-radius*.065)*.42);
 float fresnel=pow(clamp(r,0.,1.),7.);
 float bounce=pow(max(0.,-l),7.);
 float shine=pow(max(0.,l),12.);
 c+=vec3(.74,.87,1.)*(.023+fresnel*(.015+.11*band));
 c+=outer*(.22+band*.48)+inner*(.02+.18*bounce);
 c+=vec3(.75,.92,1.)*pow(z,3.)*(.27*shine+.04);
 c+=vec3(1.,.97,.93)*shine*exp(-pow(abs(r-.87)*11.,2.))*.48*orb;
 c+=vec3(.72,.95,1.)*bounce*exp(-abs(r-.78)*17.)*.28*orb;
 // Small caustic arcs at the points where rays gather around the rim.
 float shift=sin(a*3.+time*.55+local.x*3.);
 float focus=pow(abs(dot(dir,normalize(vec2(.54,.86)+local*.3))),12.);
 float flare=exp(-abs(edge-1.-radius*.048)*1.3);
 float streak=exp(-abs(edge-radius*.09)*.56);
 vec3 spectrum=.5+.5*cos(shift*5.+edge*.78+vec3(.1,2.2,4.4));
 c+=.6*streak*spectrum*(.29+.71*abs(shift));
 c+=flare*(.09+.92*focus);
 c+=pow(max(0.,l),30.)*exp(-abs(edge-radius*.13)*.72)*.68;
 c+=vec3(.25,1.,.83)*lit*fresnel*orb*.72;
 gl_FragColor=vec4(c,smoothstep(-.7,.7,edge));
}
`;
export function program(gl, vs, fs) {
  const prog = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, "pos");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  return (name) => gl.getUniformLocation(prog, name);
}
