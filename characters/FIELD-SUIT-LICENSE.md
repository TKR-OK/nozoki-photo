# Field suit · asset attribution

The demonstration asset **field-suit.glb** is adapted from **Cesium Man**,
© 2017 Cesium, licensed under [Creative Commons Attribution 4.0
International](https://creativecommons.org/licenses/by/4.0/). The adapted
asset is also made available under CC BY 4.0. Neither the Cesium logo nor any
endorsement is included or implied.

Upstream: [Khronos glTF Sample Assets / Cesium Man](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan) ·
[upstream license notice](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CesiumMan/LICENSE.md) ·
[original GLB](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMan/glTF-Binary/CesiumMan.glb).

Changes: retained the original single connected exterior suit mesh (helmet,
gloves and boots) and native joint hierarchy/inverse binds; removed the
original JPEG containing the excluded Cesium mark and the original animation
clip from the distributed binary. Painted an original, logo-free uniform
texture atlas on the retained UV layout; no original pixels are present. Added five bounded
non-intimate shape targets: ShoulderWidth, ArmMass, LegMass, WaistWidth,
and HeadSize. No additional body mesh is present under the suit.
No source file sourced under the separate Cesium mark license is included.

Source GLB SHA-256:
`b7001eaeea8254bd44773bcd247e78696d94169388fbb2a1800fc69434e777d9`

Rebuild (Python 3 with Pillow): `python3 characters/build-field-suit.py CesiumMan.glb`
