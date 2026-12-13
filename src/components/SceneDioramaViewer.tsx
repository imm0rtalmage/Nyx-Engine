import React, { useState, useRef, useEffect, useCallback } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { 
  Project, Message, CharacterProfile, Scene3DConfig, Prop3DItem, DEFAULT_SCENE_3D_CONFIG 
} from "../types";
import { 
  createProceduralGroundTexture, 
  createCompositeProp, 
  createParticleSystem, 
  disposeThreeScene 
} from "../utils/threeDioramaEngine";
import { safeFetchJson } from "../utils/apiClient";
import { 
  Box, Eye, Sparkles, Plus, Trash2, RotateCw, RotateCcw, 
  Maximize2, Minimize2, X, Sliders, RefreshCw, Wand2, 
  ChevronRight, Layers, Sun, Check
} from "lucide-react";

export interface SceneDioramaViewerProps {
  project: Project;
  messages?: Message[];
  characters?: CharacterProfile[];
  onSetProjectValue: (key: string, value: any) => void;
  onClose?: () => void;
  onShowToast?: (title: string, description: string, variant?: "success" | "error" | "info") => void;
  initialMode?: "split" | "fullscreen";
  className?: string;
}

const PROP_CATALOG = [
  { type: "stone_arch", label: "Stone Arch", category: "Architecture", icon: "🏛️" },
  { type: "pillar_column", label: "Pillar Column", category: "Architecture", icon: "🏛️" },
  { type: "tavern_table", label: "Tavern Table", category: "Furniture", icon: "🪵" },
  { type: "chest_crate", label: "Treasure Chest", category: "Furniture", icon: "📦" },
  { type: "fire_brazier", label: "Iron Brazier", category: "Lighting", icon: "🔥" },
  { type: "crystal_spire", label: "Crystal Spire", category: "Magic", icon: "💎" },
  { type: "cyber_terminal", label: "Cyber Console", category: "Sci-Fi", icon: "💻" },
  { type: "ancient_monolith", label: "Runic Monolith", category: "Magic", icon: "🗿" },
  { type: "character_token", label: "Hero Pawn", category: "Tokens", icon: "♟️" }
];

const PRESET_ATMOSPHERES: Array<{
  id: Scene3DConfig["preset"];
  label: string;
  ground: Scene3DConfig["groundTexture"];
  ambientColor: string;
  keyLightColor: string;
  fogColor: string;
  fogDensity: number;
  particles: Scene3DConfig["particles"];
}> = [
  {
    id: "tavern",
    label: "Tavern Hearth",
    ground: "wood",
    ambientColor: "#2a1c12",
    keyLightColor: "#ff9944",
    fogColor: "#120b08",
    fogDensity: 0.025,
    particles: "embers"
  },
  {
    id: "dungeon",
    label: "Dungeon Depths",
    ground: "stone",
    ambientColor: "#111827",
    keyLightColor: "#38bdf8",
    fogColor: "#05070e",
    fogDensity: 0.04,
    particles: "dust"
  },
  {
    id: "cyberpunk",
    label: "Cyber Neon",
    ground: "grid",
    ambientColor: "#1e1b4b",
    keyLightColor: "#a855f7",
    fogColor: "#070714",
    fogDensity: 0.03,
    particles: "rain"
  },
  {
    id: "forest",
    label: "Moonlit Glade",
    ground: "dirt",
    ambientColor: "#062e1e",
    keyLightColor: "#6ee7b7",
    fogColor: "#03120b",
    fogDensity: 0.035,
    particles: "spores"
  },
  {
    id: "sanctum",
    label: "Arcane Ruins",
    ground: "stone",
    ambientColor: "#2e1065",
    keyLightColor: "#f43f5e",
    fogColor: "#10061f",
    fogDensity: 0.03,
    particles: "embers"
  }
];

export const SceneDioramaViewer: React.FC<SceneDioramaViewerProps> = ({
  project,
  messages = [],
  characters = [],
  onSetProjectValue,
  onClose,
  onShowToast,
  initialMode = "split",
  className = ""
}) => {
  // Mode: split-view side panel vs full-screen overlay
  const [viewMode, setViewMode] = useState<"split" | "fullscreen">(initialMode);
  const [activeTab, setActiveTab] = useState<"camera" | "props" | "atmosphere" | "none">("camera");

  // Scene Configuration
  const [config, setConfig] = useState<Scene3DConfig>(() => project.scene3DConfig || DEFAULT_SCENE_3D_CONFIG);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  const [selectedPlacingType, setSelectedPlacingType] = useState<string | null>(null);
  const [isSyncingAI, setIsSyncingAI] = useState<boolean>(false);

  // Sync with project
  useEffect(() => {
    if (project.scene3DConfig) {
      setConfig(project.scene3DConfig);
    }
  }, [project.scene3DConfig]);

  const updateConfig = useCallback((newConfig: Scene3DConfig) => {
    setConfig(newConfig);
    onSetProjectValue("scene3DConfig", newConfig);
  }, [onSetProjectValue]);

  // Three.js Mount & Instance Refs
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const propsGroupRef = useRef<THREE.Group | null>(null);
  const groundMeshRef = useRef<THREE.Mesh | null>(null);
  const particleSystemRef = useRef<{ points: THREE.Points; update: (d: number) => void } | null>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const clockRef = useRef(new THREE.Clock());

  // Camera lerp animation target
  const targetCameraPosRef = useRef<THREE.Vector3 | null>(null);
  const targetLookAtRef = useRef<THREE.Vector3 | null>(null);

  // Raycaster for object picking & placement
  const raycasterRef = useRef(new THREE.Raycaster());
  const mouseRef = useRef(new THREE.Vector2());

  // Set camera to preset with smooth animation
  const animateCameraToPreset = useCallback((preset: "isometric" | "cinematic" | "topdown" | "orbit") => {
    if (!cameraRef.current || !controlsRef.current) return;
    
    if (preset === "isometric") {
      targetCameraPosRef.current = new THREE.Vector3(9.5, 9.5, 9.5);
      targetLookAtRef.current = new THREE.Vector3(0, 0.8, 0);
    } else if (preset === "cinematic") {
      targetCameraPosRef.current = new THREE.Vector3(0, 2.2, 6.8);
      targetLookAtRef.current = new THREE.Vector3(0, 1.2, 0);
    } else if (preset === "topdown") {
      targetCameraPosRef.current = new THREE.Vector3(0, 16, 0.01);
      targetLookAtRef.current = new THREE.Vector3(0, 0, 0);
    }
  }, []);

  // Initialize Three.js scene
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const width = container.clientWidth || 400;
    const height = container.clientHeight || 400;

    // 1. Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(config.fogColor || "#0f0c18");
    scene.fog = new THREE.FogExp2(config.fogColor || "#0f0c18", config.fogDensity || 0.025);
    sceneRef.current = scene;

    // 2. Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(9.5, 9.5, 9.5);
    cameraRef.current = camera;

    // 3. Renderer
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance"
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    rendererRef.current = renderer;

    // 4. RoomEnvironment for realistic PBR reflections
    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      pmremGenerator.dispose();
    } catch (e) {
      console.warn("RoomEnvironment PMREM not generated, proceeding with light rig:", e);
    }

    // 5. OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 3;
    controls.maxDistance = 32;
    controls.target.set(0, 0.8, 0);
    controlsRef.current = controls;

    // 6. Diorama Ground Slab (13x13 beveled diorama base)
    const slabGeo = new THREE.BoxGeometry(13, 0.6, 13);
    const groundTex = createProceduralGroundTexture(config.groundTexture || "wood");
    groundTex.colorSpace = THREE.SRGBColorSpace;
    groundTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.75,
      metalness: 0.1
    });
    const slab = new THREE.Mesh(slabGeo, groundMat);
    slab.position.set(0, -0.3, 0);
    slab.receiveShadow = true;
    scene.add(slab);
    groundMeshRef.current = slab;

    // Slab pedestal rim (beveled obsidian stone frame)
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x090c15,
      roughness: 0.9,
      metalness: 0.2
    });
    const rim = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.4, 13.6), rimMat);
    rim.position.set(0, -0.7, 0);
    scene.add(rim);

    // 7. Dynamic Lighting Rig
    const ambientLight = new THREE.AmbientLight(config.ambientColor || "#2a2238", config.ambientIntensity ?? 0.85);
    ambientLight.name = "ambient-light";
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(config.keyLightColor || "#ff9944", config.keyLightIntensity ?? 2.2);
    keyLight.position.set(7, 11, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.name = "key-light";
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x4f46e5, 0.65);
    fillLight.position.set(-6, 7, -6);
    fillLight.name = "fill-light";
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xec4899, 0.5);
    rimLight.position.set(0, 5, -8);
    rimLight.name = "rim-light";
    scene.add(rimLight);

    // 8. Props Container Group
    const propsGroup = new THREE.Group();
    propsGroup.name = "props-container";
    scene.add(propsGroup);
    propsGroupRef.current = propsGroup;

    // 9. Particle System
    const particleSys = createParticleSystem(config.particles || "embers");
    if (particleSys) {
      scene.add(particleSys.points);
      particleSystemRef.current = particleSys;
    }

    // 10. Animation Render Loop
    let running = true;
    const animate = () => {
      if (!running) return;
      animFrameIdRef.current = requestAnimationFrame(animate);
      const delta = clockRef.current.getDelta();

      // Smooth camera lerp animation
      if (targetCameraPosRef.current && cameraRef.current && controlsRef.current) {
        cameraRef.current.position.lerp(targetCameraPosRef.current, 0.08);
        controlsRef.current.target.lerp(targetLookAtRef.current || new THREE.Vector3(0, 0.8, 0), 0.08);

        if (cameraRef.current.position.distanceTo(targetCameraPosRef.current) < 0.05) {
          targetCameraPosRef.current = null;
          targetLookAtRef.current = null;
        }
      }

      // Update particles
      if (particleSystemRef.current) {
        particleSystemRef.current.update(delta);
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // 11. Resize Observer
    const resizeObserver = new ResizeObserver(() => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const newWidth = container.clientWidth;
      const newHeight = container.clientHeight;
      if (newWidth > 0 && newHeight > 0) {
        cameraRef.current.aspect = newWidth / newHeight;
        cameraRef.current.updateProjectionMatrix();
        rendererRef.current.setSize(newWidth, newHeight);
      }
    });
    resizeObserver.observe(container);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      console.warn("WebGL Context Lost on SceneDioramaViewer.");
    };
    const handleContextRestored = () => {
      console.log("WebGL Context Restored on SceneDioramaViewer.");
    };
    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    canvas.addEventListener("webglcontextrestored", handleContextRestored, false);

    return () => {
      running = false;
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      disposeThreeScene(scene, renderer);
    };
  }, []);

  // Update atmosphere, lighting, and ground texture
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    scene.background = new THREE.Color(config.fogColor || "#0f0c18");
    if (scene.fog) {
      scene.fog.color = new THREE.Color(config.fogColor || "#0f0c18");
      (scene.fog as THREE.FogExp2).density = config.fogDensity || 0.025;
    }

    const ambient = scene.getObjectByName("ambient-light") as THREE.AmbientLight;
    if (ambient) {
      ambient.color = new THREE.Color(config.ambientColor || "#2a2238");
      ambient.intensity = config.ambientIntensity ?? 0.85;
    }

    const keyLight = scene.getObjectByName("key-light") as THREE.DirectionalLight;
    if (keyLight) {
      keyLight.color = new THREE.Color(config.keyLightColor || "#ff9944");
      keyLight.intensity = config.keyLightIntensity ?? 2.2;
    }

    if (groundMeshRef.current && rendererRef.current) {
      const newTex = createProceduralGroundTexture(config.groundTexture || "wood");
      newTex.colorSpace = THREE.SRGBColorSpace;
      newTex.anisotropy = rendererRef.current.capabilities.getMaxAnisotropy();
      const mat = groundMeshRef.current.material as THREE.MeshStandardMaterial;
      if (mat.map) mat.map.dispose();
      mat.map = newTex;
      mat.needsUpdate = true;
    }

    if (particleSystemRef.current) {
      scene.remove(particleSystemRef.current.points);
      particleSystemRef.current.points.geometry.dispose();
      (particleSystemRef.current.points.material as THREE.Material).dispose();
      particleSystemRef.current = null;
    }
    const newParticles = createParticleSystem(config.particles || "embers");
    if (newParticles) {
      scene.add(newParticles.points);
      particleSystemRef.current = newParticles;
    }
  }, [config.fogColor, config.fogDensity, config.ambientColor, config.ambientIntensity, config.keyLightColor, config.keyLightIntensity, config.groundTexture, config.particles]);

  // Synchronize Props in Scene
  useEffect(() => {
    const propsGroup = propsGroupRef.current;
    if (!propsGroup) return;

    while (propsGroup.children.length > 0) {
      const child = propsGroup.children[0];
      propsGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
            else obj.material.dispose();
          }
        }
      });
    }

    config.props.forEach((p: Prop3DItem) => {
      const propGroup = createCompositeProp(p.type, p.tint);
      propGroup.position.set(p.position[0], p.position[1], p.position[2]);
      propGroup.rotation.set(p.rotation[0], p.rotation[1], p.rotation[2]);
      propGroup.scale.set(p.scale[0], p.scale[1], p.scale[2]);
      propGroup.userData = { propId: p.id, type: p.type, name: p.name };

      if (selectedPropId && p.id === selectedPropId) {
        const selRing = new THREE.Mesh(
          new THREE.TorusGeometry(1.2, 0.04, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        );
        selRing.rotation.x = Math.PI / 2;
        selRing.position.set(0, 0.06, 0);
        selRing.name = "selection-ring";
        propGroup.add(selRing);
      }

      propsGroup.add(propGroup);
    });
  }, [config.props, selectedPropId]);

  // Camera preset animation
  useEffect(() => {
    if (config.cameraPreset) {
      animateCameraToPreset(config.cameraPreset);
    }
  }, [config.cameraPreset, animateCameraToPreset]);

  // Raycasting Click Handler
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const camera = cameraRef.current;
    const scene = sceneRef.current;
    if (!canvas || !camera || !scene) return;

    const rect = canvas.getBoundingClientRect();
    mouseRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouseRef.current.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycasterRef.current.setFromCamera(mouseRef.current, camera);

    // 1. Placing Mode: Check ground plane intersection
    if (selectedPlacingType && groundMeshRef.current) {
      const groundHits = raycasterRef.current.intersectObject(groundMeshRef.current);
      if (groundHits.length > 0) {
        const pt = groundHits[0].point;
        const snapX = Math.round(pt.x * 2) / 2;
        const snapZ = Math.round(pt.z * 2) / 2;
        
        const newPropId = `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const catalogItem = PROP_CATALOG.find(i => i.type === selectedPlacingType);
        const newProp: Prop3DItem = {
          id: newPropId,
          type: selectedPlacingType,
          name: catalogItem?.label || "New Prop",
          position: [snapX, 0, snapZ],
          rotation: [0, 0, 0],
          scale: [1, 1, 1]
        };

        const updatedProps = [...config.props, newProp];
        updateConfig({ ...config, props: updatedProps });
        setSelectedPropId(newPropId);
        setSelectedPlacingType(null);
        onShowToast?.("🎯 Prop Placed", `Added ${newProp.name} to 3D Stage.`, "success");
        return;
      }
    }

    // 2. Selection Mode: Test intersection with props
    if (propsGroupRef.current) {
      const hits = raycasterRef.current.intersectObjects(propsGroupRef.current.children, true);
      if (hits.length > 0) {
        let target: THREE.Object3D | null = hits[0].object;
        while (target && target.parent !== propsGroupRef.current) {
          target = target.parent;
        }
        if (target && target.userData?.propId) {
          setSelectedPropId(target.userData.propId);
          return;
        }
      }
    }

    // Click into empty space
    setSelectedPropId(null);
  };

  // AI Sync Handler
  const handleSyncWithAI = async () => {
    setIsSyncingAI(true);
    try {
      const lastStoryMessages = [...messages]
        .reverse()
        .filter(m => m.role === "nyx" || m.role === "assistant")
        .slice(0, 3)
        .map(m => m.content)
        .reverse()
        .join("\n\n");

      const sceneText = lastStoryMessages || project.description || project.customInstructions || "An atmospheric tabletop narrative scene";

      const res = await safeFetchJson<{
        preset: Scene3DConfig["preset"];
        groundTexture: Scene3DConfig["groundTexture"];
        ambientColor: string;
        ambientIntensity: number;
        keyLightColor: string;
        keyLightIntensity: number;
        fogColor: string;
        fogDensity: number;
        particles: Scene3DConfig["particles"];
        sceneTitle: string;
        props: Prop3DItem[];
      }>("/api/parse-scene-3d", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneText,
          currentConfig: config
        })
      });

      if (res) {
        const newConfig: Scene3DConfig = {
          ...config,
          preset: res.preset || config.preset,
          groundTexture: res.groundTexture || config.groundTexture,
          ambientColor: res.ambientColor || config.ambientColor,
          ambientIntensity: res.ambientIntensity ?? config.ambientIntensity,
          keyLightColor: res.keyLightColor || config.keyLightColor,
          keyLightIntensity: res.keyLightIntensity ?? config.keyLightIntensity,
          fogColor: res.fogColor || config.fogColor,
          fogDensity: res.fogDensity ?? config.fogDensity,
          particles: res.particles || config.particles,
          sceneTitle: res.sceneTitle || "Narrative Scene",
          props: res.props && res.props.length > 0 ? res.props : config.props
        };
        updateConfig(newConfig);
        onShowToast?.("✨ 3D Scene Synchronized", `Generated atmospheric diorama: "${newConfig.sceneTitle}"`, "success");
      }
    } catch (err: any) {
      console.warn("Scene 3D parse failed:", err);
      onShowToast?.("Sync Notice", "Using narrative atmosphere heuristics.", "info");
    } finally {
      setIsSyncingAI(false);
    }
  };

  // Selected Prop Actions
  const selectedProp = config.props.find(p => p.id === selectedPropId);

  const handleRotateSelected = (deltaRad: number) => {
    if (!selectedPropId) return;
    updateConfig({
      ...config,
      props: config.props.map(p => p.id === selectedPropId ? {
        ...p,
        rotation: [p.rotation[0], p.rotation[1] + deltaRad, p.rotation[2]]
      } : p)
    });
  };

  const handleScaleSelected = (deltaScale: number) => {
    if (!selectedPropId) return;
    updateConfig({
      ...config,
      props: config.props.map(p => {
        if (p.id !== selectedPropId) return p;
        const currentScale = p.scale[0];
        const nextScale = Math.max(0.4, Math.min(3.0, currentScale + deltaScale));
        return {
          ...p,
          scale: [nextScale, nextScale, nextScale]
        };
      })
    });
  };

  const handleDeleteSelected = () => {
    if (!selectedPropId) return;
    updateConfig({
      ...config,
      props: config.props.filter(p => p.id !== selectedPropId)
    });
    setSelectedPropId(null);
  };

  const handleTintSelected = (tint: string) => {
    if (!selectedPropId) return;
    updateConfig({
      ...config,
      props: config.props.map(p => p.id === selectedPropId ? { ...p, tint } : p)
    });
  };

  const handleApplyAtmosphere = (preset: typeof PRESET_ATMOSPHERES[0]) => {
    updateConfig({
      ...config,
      preset: preset.id,
      groundTexture: preset.ground,
      ambientColor: preset.ambientColor,
      keyLightColor: preset.keyLightColor,
      fogColor: preset.fogColor,
      fogDensity: preset.fogDensity,
      particles: preset.particles,
      sceneTitle: `${preset.label} Scene`
    });
  };

  // Container styling based on split vs fullscreen
  const containerClasses = viewMode === "fullscreen"
    ? "fixed inset-0 z-50 w-screen h-screen bg-slate-950 flex flex-col"
    : `relative w-full h-full min-h-[360px] bg-slate-950 flex flex-col overflow-hidden ${className}`;

  return (
    <div className={containerClasses}>
      {/* Top Glass Control Header Bar */}
      <div className="absolute inset-x-0 top-0 pointer-events-none z-20 flex flex-col p-2.5 gap-2 select-none">
        <div className="flex items-center justify-between gap-2 p-1.5 rounded-xl bg-slate-950/90 border border-slate-800 shadow-xl pointer-events-auto">
          {/* Title Badge */}
          <div className="flex items-center gap-2 px-1.5 min-w-0">
            <div className="w-5 h-5 rounded-lg bg-purple-600/30 border border-purple-500/40 flex items-center justify-center text-purple-300 shrink-0">
              <Box size={12} />
            </div>
            <span className="text-xs font-semibold font-mono tracking-wide text-slate-200 truncate">
              {config.sceneTitle || "3D Scene Diorama"}
            </span>
          </div>

          {/* Action Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {/* AI Sync Button */}
            <button
              type="button"
              onClick={handleSyncWithAI}
              disabled={isSyncingAI}
              className="px-2.5 py-1 rounded-lg bg-purple-950/80 hover:bg-purple-900 border border-purple-700/50 text-purple-200 text-[11px] font-mono font-medium flex items-center gap-1.5 transition-all shadow-xs cursor-pointer disabled:opacity-50"
              title="Automatically parse active scene prose into 3D atmosphere & stage layout"
            >
              {isSyncingAI ? (
                <RefreshCw size={11} className="animate-spin text-purple-400" />
              ) : (
                <Wand2 size={11} className="text-purple-400" />
              )}
              <span className="hidden sm:inline">AI Sync</span>
            </button>

            {/* Sub-Panel Tabs */}
            <div className="flex items-center bg-slate-900/90 rounded-lg p-0.5 border border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === "camera" ? "none" : "camera")}
                className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all cursor-pointer ${
                  activeTab === "camera" ? "bg-purple-600 text-white font-semibold shadow-xs" : "text-slate-400 hover:text-slate-200"
                }`}
                title="Camera view angles"
              >
                <Eye size={11} className="inline mr-1" />
                Cam
              </button>
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === "props" ? "none" : "props")}
                className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all cursor-pointer ${
                  activeTab === "props" ? "bg-purple-600 text-white font-semibold shadow-xs" : "text-slate-400 hover:text-slate-200"
                }`}
                title="Placeable props catalog"
              >
                <Plus size={11} className="inline mr-0.5" />
                Props
              </button>
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === "atmosphere" ? "none" : "atmosphere")}
                className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all cursor-pointer ${
                  activeTab === "atmosphere" ? "bg-purple-600 text-white font-semibold shadow-xs" : "text-slate-400 hover:text-slate-200"
                }`}
                title="Atmosphere and mood lighting"
              >
                <Sliders size={11} className="inline mr-1" />
                Mood
              </button>
            </div>

            {/* Split / Fullscreen Toggle */}
            <button
              type="button"
              onClick={() => setViewMode(prev => prev === "fullscreen" ? "split" : "fullscreen")}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-900 transition-colors cursor-pointer"
              title={viewMode === "fullscreen" ? "Restore Split View" : "Expand to Full-Screen 3D"}
            >
              {viewMode === "fullscreen" ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>

            {/* Close / Collapse Button */}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-950/40 transition-colors cursor-pointer"
                title="Collapse 3D Diorama Panel"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Camera Presets Drawer */}
        {activeTab === "camera" && (
          <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-950/90 border border-slate-800 text-xs shadow-lg pointer-events-auto self-start">
            <span className="text-[10px] font-mono text-slate-400 px-1">View:</span>
            {(["isometric", "cinematic", "topdown"] as const).map(preset => (
              <button
                key={preset}
                type="button"
                onClick={() => updateConfig({ ...config, cameraPreset: preset })}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-medium capitalize transition-all cursor-pointer ${
                  config.cameraPreset === preset
                    ? "bg-purple-600 text-white shadow-xs"
                    : "bg-slate-900 text-slate-400 hover:text-slate-100 border border-slate-800"
                }`}
              >
                {preset}
              </button>
            ))}
            <span className="text-[10px] font-mono text-slate-500 pl-1 hidden sm:inline">
              (Drag to Orbit, Scroll to Zoom)
            </span>
          </div>
        )}

        {/* Atmosphere & Mood Lighting Drawer */}
        {activeTab === "atmosphere" && (
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-slate-950/95 border border-slate-800 text-xs shadow-xl pointer-events-auto max-w-md">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold text-purple-300">Atmosphere Moods:</span>
              <span className="text-[10px] font-mono text-slate-400">Ground: {config.groundTexture}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {PRESET_ATMOSPHERES.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleApplyAtmosphere(p)}
                  className={`p-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                    config.preset === p.id 
                      ? "bg-purple-950/70 border-purple-500 text-purple-200 shadow-xs" 
                      : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-[10.5px] font-medium truncate">{p.label}</div>
                  <div className="text-[9px] font-mono text-slate-500 capitalize">{p.particles} FX</div>
                </button>
              ))}
            </div>

            {/* Particle FX Selector */}
            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
              <span className="text-[10px] font-mono text-slate-400">Particles:</span>
              {(["none", "embers", "rain", "dust", "spores"] as const).map(fx => (
                <button
                  key={fx}
                  type="button"
                  onClick={() => updateConfig({ ...config, particles: fx })}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono capitalize cursor-pointer ${
                    config.particles === fx ? "bg-purple-600 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  {fx}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Props Catalog & Placer Drawer */}
        {activeTab === "props" && (
          <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-slate-950/95 border border-slate-800 text-xs shadow-xl pointer-events-auto max-w-lg">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-semibold text-purple-300">
                {selectedPlacingType ? "Click diorama ground to place prop" : "Select prop to place:"}
              </span>
              {selectedPlacingType && (
                <button
                  type="button"
                  onClick={() => setSelectedPlacingType(null)}
                  className="text-[10px] font-mono text-red-400 hover:underline cursor-pointer"
                >
                  Cancel Placing
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-48 overflow-y-auto pr-1">
              {PROP_CATALOG.map(item => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => setSelectedPlacingType(prev => prev === item.type ? null : item.type)}
                  className={`p-1.5 rounded-lg border text-left transition-all flex items-center gap-1.5 cursor-pointer ${
                    selectedPlacingType === item.type
                      ? "bg-purple-600 text-white border-purple-400 shadow-md"
                      : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-purple-600/40"
                  }`}
                >
                  <span className="text-sm shrink-0">{item.icon}</span>
                  <span className="text-[10px] font-medium truncate">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Selected Prop Inspector */}
        {selectedProp && (
          <div className="mt-auto self-start flex items-center gap-2 p-2 rounded-xl bg-slate-950/90 border border-sky-500/40 shadow-2xl pointer-events-auto text-xs">
            <div className="flex items-center gap-1.5 pr-2 border-r border-slate-800">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              <span className="font-mono text-[11px] font-semibold text-sky-200">
                {selectedProp.name || selectedProp.type}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleRotateSelected(-Math.PI / 4)}
                className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition-colors cursor-pointer"
                title="Rotate counter-clockwise 45°"
              >
                <RotateCcw size={12} />
              </button>
              <button
                type="button"
                onClick={() => handleRotateSelected(Math.PI / 4)}
                className="p-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition-colors cursor-pointer"
                title="Rotate clockwise 45°"
              >
                <RotateCw size={12} />
              </button>

              <button
                type="button"
                onClick={() => handleScaleSelected(0.15)}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 font-mono text-[10px] transition-colors cursor-pointer"
                title="Enlarge scale"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => handleScaleSelected(-0.15)}
                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 font-mono text-[10px] transition-colors cursor-pointer"
                title="Shrink scale"
              >
                -
              </button>

              <div className="flex items-center gap-0.5 px-1 border-l border-slate-800">
                {["#a855f7", "#38bdf8", "#ef4444", "#10b981", "#f59e0b"].map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => handleTintSelected(c)}
                    className="w-3.5 h-3.5 rounded-full border border-white/20 hover:scale-125 transition-transform cursor-pointer"
                    style={{ backgroundColor: c }}
                    title={`Tint ${c}`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={handleDeleteSelected}
                className="p-1 rounded bg-red-950/70 hover:bg-red-900 border border-red-800/50 text-red-300 transition-colors cursor-pointer ml-1"
                title="Remove prop from stage"
              >
                <Trash2 size={12} />
              </button>

              <button
                type="button"
                onClick={() => setSelectedPropId(null)}
                className="p-1 rounded hover:bg-slate-900 text-slate-400 hover:text-white transition-colors cursor-pointer"
                title="Deselect"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Placing Mode Helper Pill */}
        {selectedPlacingType && (
          <div className="mt-auto self-center px-3 py-1 rounded-full bg-purple-950/90 border border-purple-500/80 text-purple-200 text-xs font-mono shadow-2xl pointer-events-auto flex items-center gap-2">
            <Sparkles size={12} className="text-purple-400" />
            <span>Click anywhere on the diorama ground to place prop</span>
          </div>
        )}
      </div>

      {/* 3D WebGL Canvas Container */}
      <div ref={containerRef} className="relative w-full h-full min-h-[360px] select-none bg-slate-950 overflow-hidden flex-1">
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          className={`w-full h-full block ${selectedPlacingType ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
        />
      </div>
    </div>
  );
};

export default SceneDioramaViewer;
