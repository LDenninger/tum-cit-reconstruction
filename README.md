# TUM Garching in 3D

An editable Blender reconstruction of the Mathematics and Informatics building at Boltzmannstraße 3 in Garching bei München. Explore the ten office wings, the Magistrale and its twin parabolic slides, the library and three lecture theatres.

![The interactive model of TUM CIT in Garching with five camera views](viewer/preview.jpg)

## Explore locally

[Download the model and viewer](https://github.com/LDenninger/tum-cit-reconstruction/archive/refs/tags/v1.0.0.zip) and extract the ZIP. Open **[index.html](index.html)** in a browser with WebGL 2. Keep the files together. The viewer runs offline without a server or build step.

Open **[MI Garching.blend](MI%20Garching.blend)** in Blender 5.3.1 to edit the scene or render one of 27 cameras in Cycles. One unit equals one metre. The scene includes packed room signs and environment lighting. Four notes in Blender’s Text Editor document the original reconstruction workspace.

## Viewer controls

- The overview slowly orbits the building. The **Magistrale** camera follows a 64-second figure eight beneath the bridges and past the slides. The other interior cameras follow shorter loops.
- Switch views along the bottom to keep playing or stay paused. Each interior camera remembers its position on the route. Reset returns to its starting point. With reduced motion enabled, playback starts paused.
- Drag to take control, scroll or pinch to zoom, and Shift-drag or use two fingers to pan. Press Play to resume the camera path.
- Open **Layers** and choose one of the six previews. You can also use the arrow keys and press Enter to select a floor. The roof and upper floors lift off or settle back one at a time until the chosen floor is exposed. The overview keeps its angle, zoom and playback state. Choose **Full building** to restore the roof. The cuts follow the office wings and can bisect the library’s split levels.

## Optional downloads

- [44-second flythrough](https://github.com/LDenninger/tum-cit-reconstruction/releases/download/v1.0.0/tour.mp4) · MP4, 45.5 MB
- [Supporting data](https://github.com/LDenninger/tum-cit-reconstruction/releases/download/v1.0.0/supporting-data.zip) · ZIP, 252 KB. Includes the OpenStreetMap geometry, derived walls and Blender audit.

## How the model was made

Codex built the scene procedurally from public records. For example, two adjacent room outlines defined a shared wall. A mapped door interrupted that wall, and the generator added a frame, door leaf and handle. Where the records lacked dimensions, the generator used estimates.

### Used Tools

- **Codex** located sources, wrote the geometry generators and compared rendered views with reference photographs.
- **Python, PyProj, Rasterio and laspy** brought map coordinates, elevation rasters, aerial images and LiDAR returns into a common metric coordinate system.
- **Shapely and NumPy** turned floor polygons and door locations into partitions, openings and mesh geometry. **OpenCV** helped check the resulting walls against registered plans.
- **Blender 5.3.1 and its Python API** assembled the editable scene, packed assets and checked the saved meshes. **Cycles** rendered the stills.
- **A custom Metal ray tracer and FFmpeg** rendered and encoded the flythrough. **Three.js** displays a lighter mesh in the interactive viewer.

### Used Data

- **[OpenStreetMap](https://www.openstreetmap.org/way/27917482)** supplied the footprint, 1,751 indoor space outlines, door locations, stair paths, bridges and the paths of both slides.
- **[NavigaTUM and TUMonline](https://nav.tum.de/building/mi)** supplied room numbers, uses, seating capacities and floor finishes. **[TUM RoomFinder plans](https://github.com/TUM-Dev/NavigaTUM/tree/2950e691f9520b71cece71db04e2cfda82f9ed8d/data/sources/img-sources/maps/mi/plain-without-shadow)** filled gaps in wing 08 and guided library layouts.
- **[Bavarian survey data](https://geodaten.bayern.de/opengeodata/)** supplied LoD2 roof geometry, a 1 m terrain grid, 20 cm orthophotos and airborne LiDAR. These constrained ground elevations, roof heights and solar panel placement.
- **[TUM CIT’s slide specifications](https://www.cit.tum.de/cit/school/standorte/parabelrutsche/)** supplied the tube dimensions. **[Thesis photographs](https://publications.cms.bgu.tum.de/theses/Schoen_2015.pdf#page=42)** and **[bistro photographs](https://www.wilhelm-gastronomie.de/Uni-Gastronomie/)** guided the appearance of façades, railings and furniture.
- **[Poly Haven’s HDR sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)** provided environment lighting and reflections in Blender.

### Accuracy and limitations

There was no indoor scan or calibrated multi-view capture. The camera paths are synthetic.

The scene contains 4,179 mesh objects and 1,813,120 polygon faces across 3,689 unique meshes. The Blender audit in the [supporting data](#optional-downloads) found no open or nonmanifold edges in the individual solids. The solids can intersect. The audit checks mesh integrity and packed resources, with no guarantee of architectural accuracy.

The model is an independent reconstruction. Some basement and rooftop rooms are missing. Furniture, finishes, doors and many dimensions are inferred. The room index matched 1,736 of 1,903 distinct entries in the directory snapshot. Use the model for visualization. It is unsuitable for construction or wayfinding.

## Viewer development

The viewer combines real-time sunlight and shadows with baked indirect lighting. The exporter reads roughness, metallic and emission values from Blender. Four precomputed reflection maps cover the exterior, the Magistrale, the library and the lecture hall. The interior cameras also use screen-space contact shadows. Reflections, fixture placement and exposure are approximations.

At a distance, each solar module uses a single surface with filtered seams. This keeps the thin frames and glass layers from flickering during the orbit. Zoom closer to see the individual components. The viewer omits the site, outdoor vegetation, text and signs. The Blender file retains the full scene.

To regenerate [the web geometry](viewer/geometry.js) after editing the scene, run the following from the repository root. The exporter quantizes coordinates in 4 mm horizontal and 1 mm vertical increments and compresses the indexed triangles. The distant solar surfaces use the original eight-vertex laminates and rack spacing.

```sh
blender -b --factory-startup --disable-autoexec "MI Garching.blend" --python-exit-code 1 -P tools/export.py
```

Append `-- --bake` to that command to rebuild [the lighting](viewer/light.js) along with the mesh. This optional step uses the macOS command-line developer tools and a ray-tracing capable Metal GPU. It traces 256 directions at each point on a 1 m grid. The browser reads the bundled result offline on any supported WebGL 2 device. A geometry-only export leaves the existing lighting in place.

To rebuild the JavaScript bundle after editing [viewer/viewer.js](viewer/viewer.js), run `npm install` and `npm run build`. The app uses [Three.js](https://threejs.org/) r180 and OrbitControls under the [MIT license](viewer/three.LICENSE.txt).

## Sources and credits

See [LICENSE](LICENSE) for terms and third-party notices.

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The [local metric geometry and derived partition runs](#optional-downloads) are available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The [MI footprint](https://www.openstreetmap.org/way/27917482) and indoor mapping supplied 1,751 space outlines. The local geometry extract omits directory enrichment and contact fields.
- Geobasisdaten © [Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/opengeodata/), Daten verändert, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The project cropped, aligned and resampled roof, terrain, airborne laser and aerial data.
- [NavigaTUM](https://nav.tum.de/building/mi), [TUMonline](https://github.com/TUM-Dev/NavigaTUM/blob/2950e691f9520b71cece71db04e2cfda82f9ed8d/data/external/results/rooms_tumonline.csv) and [TUM RoomFinder](https://github.com/TUM-Dev/NavigaTUM/tree/2950e691f9520b71cece71db04e2cfda82f9ed8d/data/sources/img-sources/maps/mi/plain-without-shadow) provided room references and plans. Twenty additional spaces in wing 08 were traced from plan sheets. [TUM CIT](https://www.cit.tum.de/cit/school/standorte/parabelrutsche/) provided nominal slide dimensions.
- [Anian Felix Schön’s 2015 TUM thesis](https://publications.cms.bgu.tum.de/theses/Schoen_2015.pdf#page=42) and [Wilhelm & Lehmann](https://www.wilhelm-gastronomie.de/Uni-Gastronomie/) provided photographic references.
- [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, Poly Haven, CC0.
