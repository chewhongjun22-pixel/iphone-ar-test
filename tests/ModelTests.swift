// From Skyport: swiftc ios/Skyport/Models.swift tests/ModelTests.swift -o <temp path>
// Run the executable with Skyport as its working directory. No Apple SDK required.
import Foundation

@main
struct ModelTests {
    static func main() throws {
        for name in ["Marina", "DL01"] {
            let path = URL(fileURLWithPath: "ios/Skyport/" + name + ".bin")
            let data = try Data(contentsOf: path)
            let model = try ModelPacket(data: data)
            precondition(model.hubs.count == (name == "DL01" ? 4 : 0))
            precondition((try? ModelPacket(data: data.dropLast())) == nil)
            var triangles = 0
            var minX = Float.infinity, maxX = -Float.infinity
            var minZ = Float.infinity, maxZ = -Float.infinity
            for batch in model.batches {
                triangles += batch.indices.count / 12
                batch.indices.withUnsafeBytes { raw in
                    for index in raw.bindMemory(to: UInt32.self) {
                        precondition(index < batch.count)
                    }
                }
                batch.vertices.withUnsafeBytes { raw in
                    let v = raw.bindMemory(to: Float.self)
                    precondition(v.allSatisfy { $0.isFinite })
                    for i in stride(from: 0, to: v.count, by: batch.stride / 4) {
                        minX = min(v[i], minX); maxX = max(v[i], maxX)
                        minZ = min(v[i + 2], minZ); maxZ = max(v[i + 2], maxZ)
                    }
                }
            }
            if name == "Marina" {
                precondition(minX < -1500 && maxX > 1500 && minZ < -1300 && maxZ > 1300)
                precondition(triangles > 100_000)
            } else {
                precondition(Set(model.batches.map(\.id)) == [16, 17, 18, 19, 20, 21])
                let fleet = model.batches.filter { $0.id >= 20 }.reduce(0) { $0 + $1.indices.count / 12 }
                precondition(fleet > 500 && fleet <= 2000 && triangles - fleet > 5000)
                var incomplete = data
                incomplete[4] = 4
                precondition((try? ModelPacket(data: incomplete)) == nil)
                precondition(model.hubs.allSatisfy { abs($0.x) > 7 && abs($0.z) > 5 })
            }
            print(name, "OK", triangles, "unique triangles,", model.batches.count, "batches")
        }
    }
}
