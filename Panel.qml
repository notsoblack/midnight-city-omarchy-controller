import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui

Panel {
  id: root
  moduleName: "hpec.midnight-city"
  ipcTarget: "hpec.midnight-city"
  manageIpc: true

  property var agents: [
    { name: "Son of Anton", service: "son-of-anton.service", status: "checking" },
    { name: "Quiet Founder", service: "quiet-founder.service", status: "checking" },
    { name: "Quiet Builder", service: "quiet-builder.service", status: "checking" },
    { name: "HPEC Agent", service: "mcity-hpec-agent.service", status: "checking" },
    { name: "Midnight Hacker", service: "mcity-midnight.service", status: "checking" },
    { name: "Donbenito Miner", service: "mcity-donbenito.service", status: "checking" }
  ]

  readonly property int activeCount: agents.filter(a => a.status === "active").length

  function refresh() {
    statusCheck.running = true
  }

  function updateStatuses(output) {
    var lines = String(output).trim().split("\n")
    var next = agents.slice()
    for (var i = 0; i < next.length; i++) {
      next[i] = {
        name: next[i].name,
        service: next[i].service,
        status: (lines[i] || "unknown").trim() || "unknown"
      }
    }
    agents = next
  }

  Process {
    id: statusCheck
    command: [
      "bash", "-lc",
      "for s in son-of-anton.service quiet-founder.service quiet-builder.service mcity-hpec-agent.service mcity-midnight.service mcity-donbenito.service; do systemctl --user is-active \"$s\" 2>/dev/null || true; done"
    ]
    stdout: StdioCollector { id: statusOutput }
    onExited: root.updateStatuses(statusOutput.text)
  }

  Timer {
    interval: 15000
    running: true
    repeat: true
    onTriggered: root.refresh()
  }

  Component.onCompleted: refresh()

  KeyboardPanel {
    id: popup
    anchorItem: root.anchorItem
    owner: root
    bar: root.bar
    open: root.opened

    content: Column {
      width: 310
      spacing: 12

      Item {
        width: 1
        height: 8
      }

      Text {
        text: "MIDNIGHT CITY"
        color: "white"
        font.pixelSize: 16
        font.bold: true
      }

      Text {
        text: root.activeCount + " / 6 agents active"
        color: "#aaaaaa"
        font.pixelSize: 12
      }

      Repeater {
        model: root.agents

        delegate: Row {
          required property var modelData
          width: 278
          spacing: 10

          Rectangle {
            width: 9
            height: 9
            radius: 5
            anchors.verticalCenter: parent.verticalCenter
            color: modelData.status === "active" ? "#48c774"
                 : modelData.status === "checking" ? "#e0b44c"
                 : "#e05b5b"
          }

          Text {
            width: 175
            text: modelData.name
            color: "white"
            font.pixelSize: 13
          }

          Text {
            text: modelData.status.toUpperCase()
            color: modelData.status === "active" ? "#48c774" : "#bbbbbb"
            font.pixelSize: 11
          }
        }
      }

      Text {
        text: "Read-only · refreshes every 15 seconds"
        color: "#888888"
        font.pixelSize: 10
      }

      Item {
        width: 1
        height: 8
      }
    }
  }
}
