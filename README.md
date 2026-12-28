# TUM Garching in 3D

How much of a real building can a vision-language model reconstruct from one prompt and public data?

We asked **GPT-6.3 Astra** to reconstruct TUM’s Mathematics and Informatics building in Garching. We ran the experiment in **Codex** with reasoning effort set to **Ultra** and access to web search and local tools.

About **38 minutes** after the prompt, Codex delivered an editable Blender scene with ten office wings, a library, three lecture halls and the twin parabolic slides in the Magistrale, the building’s central hall.

[![Explore the TUM CIT building in 3D. Aerial view with camera positions for the library, parabolic slides and Bauer lecture hall.](viewer/teaser.png)](https://ldenninger.github.io/tum-cit-reconstruction/)

[**Explore in 3D ↗**](https://ldenninger.github.io/tum-cit-reconstruction/) · [**Download the Blender model**](https://github.com/LDenninger/tum-cit-reconstruction/raw/refs/heads/main/MI%20Garching.blend) (37.4 MB)

Blender 5.3.1 · 27 camera views · 1 Blender unit = 1 metre

## The prompt

```text
Build the most faithful, photorealistic 1:1 reconstruction ever made of TUM CIT’s
Mathematics and Informatics building (MI/FMI), Boltzmannstraße 3, Garching. Recreate every
façade, roof, courtyard, wing, floor and room, inside and out. The gold standard is a
clean, textured, editable 3D mesh of the entire building. Choose the best mesh format or
deliver a self-contained Blender scene with real geometry. An architect should be able to
slice it anywhere and match the plans. A student should recognize the most obscure
corridor. Use any tools, apps, parallel specialists and public web data you need. Reopen
the result, check scale, topology, normals and materials, compare new viewpoints against
real photos and fix every giveaway you can find. Cite sources and flag inferences and
gaps.
```

## How the model was made

Three Codex agents worked in parallel on the floor plans, the exterior and the main hall. A fourth coordinated the work, assembled **4,179 mesh objects** in Blender and checked renders against photographs.

To see how a room came together, search for `01.08.040` in Blender’s Outliner. [OpenStreetMap](https://www.openstreetmap.org/way/120741118) supplied the office outline and door location. TUM’s directory listed one workstation and a carpeted floor. The generator estimated the door dimensions and where to place the desk, chair and monitor.

Some rooms are missing, and we had no interior scan to verify the layout. Treat the reconstruction as a visualization.

### Used Tools

- **Codex** searched for sources, wrote the geometry generators and ran them.
- **Python, pyproj, Rasterio and laspy** aligned maps, aerial imagery and laser measurements in a common coordinate system.
- **Shapely and NumPy** turned adjacent room outlines into shared walls with openings for doors. **OpenCV** helped compare the geometry with floor plans.
- **Blender’s Python API** assembled the meshes and materials. **Cycles** rendered the views above.
- **Three.js** renders a lighter version of the model on the web. A custom **Metal** ray tracer and **FFmpeg** produced the flythrough.

### Used Data

- **[OpenStreetMap](https://www.openstreetmap.org/way/27917482)** supplied the building footprint, 1,751 indoor space outlines, door locations, stairs, bridges and both slide paths.
- **[NavigaTUM](https://nav.tum.de/building/mi) and [TUMonline](https://github.com/TUM-Dev/NavigaTUM/blob/2950e691f9520b71cece71db04e2cfda82f9ed8d/data/external/results/rooms_tumonline.csv)** supplied room numbers, uses, capacities and floor finishes. **[TUM RoomFinder plans](https://github.com/TUM-Dev/NavigaTUM/tree/2950e691f9520b71cece71db04e2cfda82f9ed8d/data/sources/img-sources/maps/mi/plain-without-shadow)** filled in 20 spaces in wing 08 and guided the library layout.
- **[Bavarian survey data](https://geodaten.bayern.de/opengeodata/)** supplied roof geometry, a 1 m terrain grid, 20 cm aerial imagery and airborne LiDAR. The generator fitted the slope of the Magistrale’s glass roof to 9,425 laser returns.
- **[TUM CIT’s slide specifications](https://www.cit.tum.de/cit/school/standorte/parabelrutsche/)** supplied the tube dimensions. Photographs from [Anian Felix Schön’s 2015 thesis](https://publications.cms.bgu.tum.de/theses/Schoen_2015.pdf#page=42) and [Wilhelm & Lehmann](https://www.wilhelm-gastronomie.de/Uni-Gastronomie/) guided the façades, railings and furniture.
- **[Poly Haven’s HDR sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)** by Greg Zaal and Jarod Guest (CC0) provided the lighting and reflections in Blender.

## Sources and credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The [geometry and derived walls](https://github.com/LDenninger/tum-cit-reconstruction/releases/download/v1.0.0/supporting-data.zip) are available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- Geobasisdaten © [Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/opengeodata/), Daten verändert, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The project cropped, aligned and resampled the survey data.

See [LICENSE](LICENSE) for reuse terms and third-party notices.
