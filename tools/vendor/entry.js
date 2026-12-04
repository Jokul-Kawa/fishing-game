// 打包成 IIFE，挂到 window.THREE（file:// 下不能用 ES module）
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
const THREE = Object.assign({}, THREE_NS, { GLTFLoader, MeshoptDecoder, BufferGeometryUtils, SkeletonUtils, RGBELoader });
window.THREE = THREE;
