// =========================
        // Wired Dots Background
        // =========================
        const container = document.getElementById('canvas-container');
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(window.innerWidth, window.innerHeight);
        container.appendChild(renderer.domElement);

        // Parameters
        const PARAMS = {
            count: 650,        // number of dots
            area: 120,         // scene cube size
            speed: 0.05,       // dot speed multiplier
            linkDistance: 7.5, // max distance to draw a wire
            maxPerDot: 5       // max connections per dot
        };

        // Geometry for dots
        const positions = new Float32Array(PARAMS.count * 3);
        const velocities = new Float32Array(PARAMS.count * 3);
        for (let i = 0; i < PARAMS.count; i++) {
            const i3 = i * 3;
            positions[i3 + 0] = (Math.random() - 0.5) * PARAMS.area;
            positions[i3 + 1] = (Math.random() - 0.5) * PARAMS.area * 0.6; // slightly flatter
            positions[i3 + 2] = (Math.random() - 0.5) * PARAMS.area;
            // small random velocities
            velocities[i3 + 0] = (Math.random() - 0.5) * PARAMS.speed;
            velocities[i3 + 1] = (Math.random() - 0.5) * PARAMS.speed;
            velocities[i3 + 2] = (Math.random() - 0.5) * PARAMS.speed;
        }

        const dotsGeo = new THREE.BufferGeometry();
        dotsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const dotsMat = new THREE.PointsMaterial({ size: 0.06, transparent: true, opacity: 0.9, color: 0x7df9ff, blending: THREE.AdditiveBlending });
        const dots = new THREE.Points(dotsGeo, dotsMat);
        scene.add(dots);

        // Lines: preallocate a big buffer and reuse it each frame
        const MAX_SEGMENTS = PARAMS.count * PARAMS.maxPerDot; // rough upper bound
        const linePositions = new Float32Array(MAX_SEGMENTS * 6); // 2 points per segment * 3 coords
        const lineAlphas = new Float32Array(MAX_SEGMENTS);       // per-segment alpha based on distance

        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
        lineGeo.setAttribute('alpha', new THREE.BufferAttribute(lineAlphas, 1));
        const lineMat = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
                uTime: { value: 0 },
                uColorA: { value: new THREE.Color('#00f5ff') },
                uColorB: { value: new THREE.Color('#ff00ff') }
            },
            vertexShader: `
                attribute float alpha;
                varying float vAlpha;
                void main() {
                    vAlpha = alpha;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform float uTime;
                uniform vec3 uColorA;
                uniform vec3 uColorB;
                varying float vAlpha;
                void main() {
                    // soft color shift over time
                    float t = 0.5 + 0.5 * sin(uTime * 0.2);
                    vec3 color = mix(uColorA, uColorB, t);
                    gl_FragColor = vec4(color, vAlpha);
                }
            `
        });
        const lines = new THREE.LineSegments(lineGeo, lineMat);
        scene.add(lines);

        camera.position.z = 45;

        // Mouse attraction
        const mouse = new THREE.Vector2(0, 0);
        const mouse3 = new THREE.Vector3();
        const raycaster = new THREE.Raycaster();
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

        document.addEventListener('mousemove', (e) => {
            mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
            mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
            raycaster.setFromCamera(mouse, camera);
            raycaster.ray.intersectPlane(plane, mouse3);
        });

        // Animation loop
        let time = 0;
        function animate() {
            requestAnimationFrame(animate);
            time += 1.0;

            const pos = dotsGeo.attributes.position.array;
            const vel = velocities;
            const half = PARAMS.area * 0.5;

            // Move dots + wrap
            for (let i = 0; i < PARAMS.count; i++) {
                const i3 = i * 3;
                // subtle pull toward mouse
                const dx = mouse3.x - pos[i3 + 0];
                const dy = mouse3.y - pos[i3 + 1];
                const dz = mouse3.z - pos[i3 + 2];
                const dist2 = dx*dx + dy*dy + dz*dz;
                const pull = Math.exp(-dist2 * 0.02) * 0.003; // gentle, distance-based
                vel[i3 + 0] += dx * pull;
                vel[i3 + 1] += dy * pull;
                vel[i3 + 2] += dz * pull;

                pos[i3 + 0] += vel[i3 + 0];
                pos[i3 + 1] += vel[i3 + 1];
                pos[i3 + 2] += vel[i3 + 2];

                // bounds wrap for a continuous field
                for (let k = 0; k < 3; k++) {
                    if (pos[i3 + k] > half) pos[i3 + k] = -half;
                    if (pos[i3 + k] < -half) pos[i3 + k] = half;
                }

                // slight damping to keep motion calm
                vel[i3 + 0] *= 0.995;
                vel[i3 + 1] *= 0.995;
                vel[i3 + 2] *= 0.995;
            }
            dotsGeo.attributes.position.needsUpdate = true;

            // Rebuild line segments efficiently
            const maxDist = PARAMS.linkDistance;
            let segIndex = 0;
            const perDot = new Uint16Array(PARAMS.count);

            for (let i = 0; i < PARAMS.count; i++) {
                if (perDot[i] >= PARAMS.maxPerDot) continue;
                const ix = pos[i*3], iy = pos[i*3+1], iz = pos[i*3+2];
                for (let j = i + 1; j < PARAMS.count; j++) {
                    if (perDot[j] >= PARAMS.maxPerDot) continue;
                    const jx = pos[j*3], jy = pos[j*3+1], jz = pos[j*3+2];
                    const dx = ix - jx, dy = iy - jy, dz = iz - jz;
                    const d = Math.sqrt(dx*dx + dy*dy + dz*dz);
                    if (d < maxDist) {
                        if (segIndex >= MAX_SEGMENTS) break;
                        // alpha fades with distance (closer = brighter)
                        const a = 1.0 - (d / maxDist);
                        const p = segIndex * 6;
                        linePositions[p+0] = ix; linePositions[p+1] = iy; linePositions[p+2] = iz;
                        linePositions[p+3] = jx; linePositions[p+4] = jy; linePositions[p+5] = jz;
                        lineAlphas[segIndex] = Math.max(0.1, a * 0.9);
                        segIndex++;
                        perDot[i]++; perDot[j]++;
                        if (perDot[i] >= PARAMS.maxPerDot) break;
                    }
                }
            }

            // Trim / flag the rest of the buffer far offscreen & zero alpha
            for (let k = segIndex; k < MAX_SEGMENTS; k++) {
                const p = k * 6;
                linePositions[p+0] = linePositions[p+1] = linePositions[p+2] = 1e6;
                linePositions[p+3] = linePositions[p+4] = linePositions[p+5] = 1e6;
                lineAlphas[k] = 0.0;
            }

            lineGeo.attributes.position.needsUpdate = true;
            lineGeo.attributes.alpha.needsUpdate = true;
            lineMat.uniforms.uTime.value = time * 0.016; // ~60fps seconds

            // subtle parallax from mouse
            camera.position.x += ((mouse.x * 6) - camera.position.x) * 0.03;
            camera.position.y += ((mouse.y * 3) - camera.position.y) * 0.03;
            camera.lookAt(scene.position);

            renderer.render(scene, camera);
        }
        animate();

        // Resize
        window.addEventListener('resize', () => {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        });

        // Smooth scroll for nav links
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', (e) => {
                e.preventDefault();
                document.querySelector(anchor.getAttribute('href')).scrollIntoView({ behavior: 'smooth' });
            });
        });

        // Simple form handler
        document.querySelector('.contact-form').addEventListener('submit', (e) => {
            e.preventDefault();
            alert('Thank you for your message! I will get back to you soon.');
            e.target.reset();
        });

        // Scroll-in animations
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => { if (entry.isIntersecting) { entry.target.style.animation = 'fadeInUp 1s ease forwards'; } });
        }, { threshold: 0.1, rootMargin: '0px 0px -100px 0px' });
        document.querySelectorAll('.card, .skill-tag').forEach(el => observer.observe(el));