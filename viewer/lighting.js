import * as T from 'three';

export async function inflate(encoded) {
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function lighting() {
  const data = await inflate(window.lightData);
  delete window.lightData;
  const volume = 224 * 144 * 28 * 4,
    stride = 512 * 256 * 4;
  const field = new T.Data3DTexture(new Uint8Array(data, 0, volume), 224, 144, 28);
  field.format = T.RGBAFormat;
  field.magFilter = field.minFilter = T.LinearFilter;
  field.needsUpdate = true;
  const probes = Array.from({ length: 4 }, (_, i) => {
    const tex = new T.DataTexture(new Uint8Array(data, volume + i * stride, stride), 512, 256);
    tex.wrapS = T.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  });
  const uniforms = {
    lightField: { value: field },
    reflectionMap: { value: probes[0] },
    inside: { value: 0 },
    section: { value: 0 },
  };
  return {
    setView(i, cut) {
      uniforms.inside.value = i ? 1 : 0;
      uniforms.section.value = cut;
      uniforms.reflectionMap.value = probes[[0, 1, 1, 2, 3][i]];
    },
    material(color, flags, roughness, metalness, emission) {
      const glass = !!(flags & 1),
        solar = !!(flags & 8),
        slide = !!(flags & 64);
      const mat = new T.MeshStandardMaterial({
        color: solar ? 0x182940 : color,
        metalness: solar ? 0.23 : metalness,
        roughness: solar ? 0.59 : Math.max(roughness, 0.12),
        emissive: color,
        emissiveIntensity: emission,
        flatShading: !slide,
        transparent: glass,
        opacity: glass ? 0.31 : 1,
        depthWrite: !glass,
      });
      const grain = flags & 16 ? 1 : flags & 32 ? 2 : solar ? 3 : 0;
      if (flags & 128) mat.defines.OUTDOORS = 1;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, { surface: { value: grain } });
        shader.vertexShader =
          'varying vec3 worldPoint;\nvarying vec2 tile;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            worldPoint=position; tile=uv;
            #ifdef USE_INSTANCING
              worldPoint=(instanceMatrix * vec4(position,1.)).xyz;
            #endif`,
          );
        shader.fragmentShader =
          helpers +
          shader.fragmentShader
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + finish)
            .replace('#include <aomap_fragment>', bounce)
            .replace(
              '#include <opaque_fragment>',
              `
            // Preserve highlight detail while retaining deep material colours.
            vec3 c=outgoingLight*mix(1.04,1.25,inside);
            outgoingLight=clamp(c*(1.0+c*.14)/(1.0+c*.89),0.,1.);
            #include <opaque_fragment>
          `,
            );
      };
      return mat;
    },
  };
}

const helpers = `
  varying vec3 worldPoint;
  varying vec2 tile;
  uniform highp sampler3D lightField;
  uniform sampler2D reflectionMap;
  uniform float inside,section,surface;
  float noise2(vec2 uv) {
    vec2 p=floor(uv), f=fract(uv);
    f=f*f*(3.-2.*f);
    vec4 h=fract(sin(dot(p,vec2(12.99,78.233))+vec4(0.,12.99,78.233,91.223))*4375.13);
    return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
  }
  float seam(vec2 uv, float width) {
    vec2 px=max(fwidth(uv),vec2(.0001));
    vec2 dist=.5-abs(fract(uv)-.5);
    vec2 coverage=(1.-smoothstep(vec2(0.),px+width,dist))*min(vec2(1.),width/px);
    return max(coverage.x,coverage.y);
  }
`;
const finish = `
  vec3 wn=inverseTransformDirection(normal,viewMatrix);
  vec2 p=abs(wn.z)>.65?worldPoint.xy:(abs(wn.y)>.65?worldPoint.xz:worldPoint.yz);
  if(surface==3.) {
    // Limit contrast from the metal frames as they drop below a pixel.
    diffuseColor.rgb+=vec3(.14,.17,.22)*seam(tile,.046);
  } else if(surface>0. && inside>.5) {
    float fade=1.-smoothstep(.02,.12,length(fwidth(p)));
    if(surface==1.) {
      diffuseColor.rgb*=1.+fade*(.22*(noise2(p*vec2(2.,21.))-.5)+.1*(noise2(p*vec2(6.,90.))-.5));
    } else {
      diffuseColor.rgb*=1.+.13*fade*(noise2(p*43.)-.5)-.45*seam(p/.6,.005);
    }
  }
`;
const bounce = `
  vec3 sampleAt=(worldPoint+wn*.53+vec3(112.,79.,5.))/vec3(224.,144.,28.);
  vec3 baked=texture(lightField,sampleAt).rgb;
  baked=4.*baked*baked;
  float up=clamp(wn.z*.5+.5,0.,1.);
  vec3 ambient=vec3(.095,.091,.088)+up*.12+baked*(.64+.41*up);
  ambient*=1.-.14*inside;
  #ifdef OUTDOORS
    // Beyond the light grid, blend to open sky instead of stretching
    // the last row of shadows across the lawns and forecourt.
    vec2 edge=min(sampleAt.xy,1.-sampleAt.xy)*vec2(224.,144.);
    vec3 sky=vec3(.19,.22,.25)+up*vec3(.38,.41,.42);
    ambient=mix(sky,ambient*.78,smoothstep(0.,6.,min(edge.x,edge.y)));
  #else
    ambient+=.33*section;
  #endif
  reflectedLight.indirectDiffuse=material.diffuseColor*ambient;

  vec3 r=reflect(normalize(worldPoint-cameraPosition),wn);
  vec2 envUV=vec2(atan(r.y,r.x),asin(clamp(r.z,-1.,1.)))/vec2(6.2831853,3.14159265)+.5;
  float rough=material.roughness;
  vec3 probeLight=textureLod(reflectionMap,envUV,rough*6.5).rgb;
  probeLight=4.*probeLight*probeLight;
  float fres=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),5.);
  vec3 gloss=mix(material.specularColor,vec3(1.),fres);
  reflectedLight.indirectSpecular+=gloss*probeLight*(1.-.84*rough)*(surface == 3. ? .48 : 1.);
  #ifdef OPAQUE
    reflectedLight.directSpecular=min(reflectedLight.directSpecular,vec3(1.8));
  #else
    diffuseColor.a=mix(opacity,.85,fres);
  #endif
`;

// Reconstruct nearby surfaces from scene depth for contact shadows.
// Only the interior views need the additional render target and full-screen pass.
export function contactPass(renderer) {
  const target = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1), samples: 4 });
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    colors: { value: target.texture },
    depth: { value: target.depthTexture },
    inverseProjection: { value: new T.Matrix4() },
    pixels: { value: new T.Vector2() },
    projectionScale: { value: 1 },
  };
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
      varying vec2 tc;
      void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
      varying vec2 tc;
      uniform sampler2D colors,depth;
      uniform vec2 pixels;
      uniform mat4 inverseProjection;
      uniform float projectionScale;
      vec3 positionAt(vec2 uv){
        vec4 q=inverseProjection*vec4(uv*2.-1.,texture2D(depth,uv).r*2.-1.,1.);
        return q.xyz/q.w;
      }
      vec3 tangent(vec3 p,vec2 d){
        vec3 a=positionAt(tc+d)-p,b=p-positionAt(tc-d);
        return abs(a.z)<abs(b.z)?a:b;
      }
      void main(){
        gl_FragColor=texture2D(colors,tc);
        vec3 p=positionAt(tc);
        vec3 n=normalize(cross(tangent(p,vec2(pixels.x,0.)),tangent(p,vec2(0.,pixels.y))));
        if(p.z> -105.){
          float radius=clamp(.95*projectionScale/-p.z,6.,90.);
          float visibility=0.;
          vec2 dir=vec2(1.,0.);
          for(int i=0;i<28;i++){
            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
            float t=(float(i)+.5)/28.;
            vec2 off=round(dir*(2.+radius*t*t))*pixels;
            vec3 v=positionAt(tc+off)-p;
            float d=length(v);
            float facing=max(0.,(dot(n,v)-.003)/max(d,.001)-.08);
            visibility+=facing*(1.-smoothstep(.12,1.45,d));
          }
          gl_FragColor.rgb*=exp(-4.3*visibility/28.);
        }
        #include <colorspace_fragment>
      }`,
    }),
  );
  return (scene, camera) => {
    const { width, height } = renderer.domElement;
    target.setSize(width, height);
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
    uniforms.pixels.value.set(1 / width, 1 / height);
    uniforms.projectionScale.value = 0.5 * height * camera.projectionMatrix.elements[5];
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(quad, quadCamera);
  };
}
