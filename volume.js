import * as T from "three";

// NumPy's last index (height) is the fastest moving texture axis.
export function makeVolume(w, d, h) {
  const values = new Uint16Array(120);
  const tex = new T.Data3DTexture(values, 4, 5, 6);
  tex.format = T.RedFormat;
  tex.type = T.HalfFloatType;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  const uniforms = {
    field: { value: tex },
    direction: { value: new T.Vector3() },
    size: { value: new T.Vector3(w, d, h) },
    ramp: {
      value: ["#3c7fdb", "#92cafa", "#ecefdc", "#ffb253", "#eb5128"].map(
        (c) => new T.Color(c),
      ),
    },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
 varying vec3 entry;
 uniform vec3 size;
 void main(){
 entry=position/size+0.5;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`,
    fragmentShader: `
 uniform highp sampler3D field;
 uniform vec3 size,direction,ramp[5];
 varying vec3 entry;
 void main(){
 vec3 ray=-direction/size;
 vec3 dist=(step(vec3(0.),ray)-entry)/mix(ray,vec3(1.e-7),lessThan(abs(ray),vec3(1.e-7)));
 float ds=max(0.,min(dist.x,min(dist.y,dist.z)))/40.;
 vec4 acc=vec4(0.);
 for(int i=0;i<40;i++){
 vec3 p=entry+ray*(float(i)+.5)*ds;
 float t=texture(field,p.zyx).r;
 float x=clamp((t-12.)/5.,0.,4.);
 int k=min(3,int(x));
 vec3 rgb=mix(ramp[k],ramp[k+1],x-float(k));
 float alpha=1.-exp(-ds*(.21+.26*smoothstep(22.,32.,t)));
 acc+=(1.-acc.a)*alpha*vec4(rgb,1.);
 }
 gl_FragColor=vec4(acc.rgb/max(acc.a,.00001),acc.a);
 #include <colorspace_fragment>
 }`,
  });
  const mesh = new T.Mesh(new T.BoxGeometry(w, d, h), material);
  mesh.position.set(w / 2, d / 2, h / 2);
  mesh.renderOrder = 1;
  mesh.setField = (t) => {
    for (let i = 0; i < 120; i++) values[i] = T.DataUtils.toHalfFloat(t[i]);
    tex.needsUpdate = true;
  };
  material.addEventListener("dispose", () => tex.dispose());
  return mesh;
}
