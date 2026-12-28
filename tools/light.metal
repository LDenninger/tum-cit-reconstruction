#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace metal::raytracing;

// Store a colour field on a 1 m grid, followed by four equirectangular reflection probes.
constant float3 probes[] = {{0,0,45},{2,-7,7},{-80,-23,5},{84,-3,2}};
constant float3 sun = float3(.3958,-.0583,.9165);
constant uint volume = 224*144*28;
kernel void light(primitive_acceleration_structure geometry [[buffer(0)]],
    device const packed_float3 *vertices [[buffer(1)]], device const packed_uint3 *faces [[buffer(2)]],
    device const float4 *material [[buffer(3)]], device uchar4 *out [[buffer(4)]],
    uint i [[thread_position_in_grid]]) {
  bool grid = i < volume;
  uint j = grid ? 0 : i-volume;
  float3 origin = grid ? float3(i%224, (i/224)%144, i/(224*144)) + float3(-111.5,-78.5,-4.5)
                       : probes[j/(512*256)];
  intersector<triangle_data> tracer;
  tracer.assume_geometry_type(geometry_type::triangle);
  int samples = grid ? 256 : 4;
  float3 total = 0;
  for (int k=0;k<samples;k++) {
    float z = 2.f*(k+.5f)/samples-1.f, angle=2.39996323f*k;
    if (!grid) {
      z = sin(((float((j/512)%256)+.25f+.5f*(k/2))/256.f-.5f)*M_PI_F);
      angle = ((float(j%512)+.25f+.5f*(k%2))/512.f-.5f)*2*M_PI_F;
    }
    float3 dir=float3(sqrt(max(0.f,1.f-z*z))*float2(cos(angle),sin(angle)),z);
    auto h=tracer.intersect(ray(origin,dir,.012f,320.f),geometry);
    if(h.type==intersection_type::none) {
      float3 sky=mix(float3(1.45,1.56,1.65),float3(.37,.68,1.14),saturate(z));
      total+=z>0 ? sky+float3(2.4,2,1.6)*powr(saturate(dot(dir,sun)),80.f) : float3(.16,.18,.22);
      continue;
    }
    uint3 f=faces[h.primitive_id];
    float3 a=vertices[f.x], b=vertices[f.y], c=vertices[f.z];
    float3 n=normalize(cross(b-a,c-a));
    float4 albedo=material[h.primitive_id];
    float3 q=origin+dir*h.distance+.003f*n;
    float lambert=max(0.f,dot(n,sun));
    if(lambert>0 && tracer.intersect(ray(q,sun,.002f,250.f),geometry).type!=intersection_type::none)
      lambert=0;
    float ambient=(grid?.095f:.38f)+max(0.f,n.z)*(grid?.07f:.22f);
    total+=albedo.rgb*(ambient+min(albedo.w,4.f)+float3(2.0,1.77,1.45)*lambert);
  }
  // Square-root encoding preserves darker rooms at eight bits per channel.
  out[i]=uchar4(uchar3(round(255*sqrt(saturate(total/(samples*4.f))))),255);
}
