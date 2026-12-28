// Optional offline light bake. The browser only needs the packed result.
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <cstdio>

int main(int argc, char **argv) {
  @autoreleasepool {
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    if (argc != 2 || !device.supportsRaytracing) {
      fprintf(stderr, "Ray-tracing capable Metal device required.\n");
      return 1;
    }
    auto load = [&](NSString *path) {
      NSData *data = [NSData dataWithContentsOfFile:path];
      return [device newBufferWithBytes:data.bytes length:data.length options:MTLResourceStorageModeShared];
    };
    auto vertices = load(@"vertices"), indices = load(@"index"), colors = load(@"colors");
    auto mesh = [MTLAccelerationStructureTriangleGeometryDescriptor descriptor];
    mesh.vertexBuffer = vertices;
    mesh.vertexStride = 12;
    mesh.indexBuffer = indices;
    mesh.indexType = MTLIndexTypeUInt32;
    mesh.triangleCount = indices.length/12;
    mesh.opaque = YES;
    auto desc = [MTLPrimitiveAccelerationStructureDescriptor descriptor];
    desc.geometryDescriptors = @[mesh];
    auto sizes = [device accelerationStructureSizesWithDescriptor:desc];
    auto accel = [device newAccelerationStructureWithSize:sizes.accelerationStructureSize];
    auto scratch = [device newBufferWithLength:sizes.buildScratchBufferSize options:MTLResourceStorageModePrivate];
    auto queue = [device newCommandQueue];
    auto cb = [queue commandBuffer];
    auto builder = [cb accelerationStructureCommandEncoder];
    [builder buildAccelerationStructure:accel descriptor:desc scratchBuffer:scratch scratchBufferOffset:0];
    [builder endEncoding];
    NSError *error = nil;
    NSString *source = [NSString stringWithContentsOfFile:[NSString stringWithUTF8String:argv[1]]
                                               encoding:NSUTF8StringEncoding error:&error];
    auto library = [device newLibraryWithSource:source options:nil error:&error];
    if (!library) { NSLog(@"%@",error); return 1; }
    auto kernel = [device newComputePipelineStateWithFunction:[library newFunctionWithName:@"light"] error:&error];
    if (!kernel) { NSLog(@"%@",error); return 1; }
    const int count = 224*144*28 + 4*512*256;
    auto out = [device newBufferWithLength:count*4 options:MTLResourceStorageModeShared];
    auto pass = [cb computeCommandEncoder];
    [pass setComputePipelineState:kernel];
    [pass setAccelerationStructure:accel atBufferIndex:0];
    [pass setBuffer:vertices offset:0 atIndex:1];
    [pass setBuffer:indices offset:0 atIndex:2];
    [pass setBuffer:colors offset:0 atIndex:3];
    [pass setBuffer:out offset:0 atIndex:4];
    [pass dispatchThreads:MTLSizeMake(count,1,1) threadsPerThreadgroup:MTLSizeMake(128,1,1)];
    [pass endEncoding];
    [cb commit];
    [cb waitUntilCompleted];
    if (cb.error) { NSLog(@"%@",cb.error); return 1; }
    return ![[NSData dataWithBytes:out.contents length:out.length] writeToFile:@"light" atomically:YES];
  }
}
