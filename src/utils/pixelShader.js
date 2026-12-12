import * as THREE from 'three';

export const PixelShader = {
    uniforms: {
        tDiffuse: { value: null },
        pixelSize: { value: 1.5 },
        brightness: { value: 1.15 },
        contrast: { value: 1.05 },
        outlineStrength: { value: 0.08 },
        resolution: { value: new THREE.Vector2() }
    },
    vertexShader: `
        varying vec2 vUv;

        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 resolution;
        uniform float pixelSize;
        uniform float brightness;
        uniform float contrast;
        uniform float outlineStrength;
        varying vec2 vUv;

        float luminance(vec3 color) {
            return dot(color, vec3(0.299, 0.587, 0.114));
        }

        void considerPaletteColor(
            vec3 color,
            vec3 candidate,
            inout vec3 closest,
            inout float closestDistance
        ) {
            float distance = dot(color - candidate, color - candidate);
            if (distance < closestDistance) {
                closest = candidate;
                closestDistance = distance;
            }
        }

        vec3 quantizePalette(vec3 color) {
            vec3 closest = vec3(11.0, 18.0, 13.0) / 255.0;
            float closestDistance = dot(color - closest, color - closest);
            considerPaletteColor(color, vec3(36.0, 91.0, 120.0) / 255.0, closest, closestDistance);
            considerPaletteColor(color, vec3(168.0, 226.0, 248.0) / 255.0, closest, closestDistance);
            considerPaletteColor(color, vec3(36.0, 84.0, 59.0) / 255.0, closest, closestDistance);
            considerPaletteColor(color, vec3(82.0, 163.0, 87.0) / 255.0, closest, closestDistance);
            considerPaletteColor(color, vec3(247.0, 243.0, 198.0) / 255.0, closest, closestDistance);
            return closest;
        }

        float edgeMask(vec2 uv) {
            vec2 texel = 1.0 / resolution;
            vec3 center = texture2D(tDiffuse, uv).rgb;
            vec3 left = texture2D(tDiffuse, uv - vec2(texel.x, 0.0)).rgb;
            vec3 right = texture2D(tDiffuse, uv + vec2(texel.x, 0.0)).rgb;
            vec3 up = texture2D(tDiffuse, uv - vec2(0.0, texel.y)).rgb;
            vec3 down = texture2D(tDiffuse, uv + vec2(0.0, texel.y)).rgb;

            float diff = abs(luminance(center) - luminance(left));
            diff += abs(luminance(center) - luminance(right));
            diff += abs(luminance(center) - luminance(up));
            diff += abs(luminance(center) - luminance(down));

            return clamp(diff * 2.5, 0.0, 1.0);
        }

        void main() {
            vec2 dxy = max(pixelSize, 1.0) / resolution;
            vec2 coord = dxy * floor(vUv / dxy);

            vec4 texel = texture2D(tDiffuse, coord);
            vec3 color = texel.rgb;

            color = (color - 0.5) * contrast + 0.5;
            color *= brightness;
            color = quantizePalette(clamp(color, 0.0, 1.0));

            float edge = edgeMask(coord);
            float edgeThreshold = 1.0 - clamp(outlineStrength * 8.0, 0.0, 0.9);
            float outline = step(edgeThreshold, edge);

            color = mix(color, vec3(11.0, 18.0, 13.0) / 255.0, outline);
            gl_FragColor = vec4(color, texel.a);
        }
    `
};
