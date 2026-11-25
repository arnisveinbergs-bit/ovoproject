# mpxj-inspect

Throw-away inspection tools used before Phase 1 to see what the sample `.mpp` contains.
They are plain Java (no build system) and run against an MPXJ distribution.

```bash
# one-time: JDK 21 (Temurin) and MPXJ 16.11.0 (https://github.com/joniles/mpxj/releases)
export JAVA_HOME=/path/to/jdk-21/Contents/Home
export MPXJ=/path/to/mpxj            # folder that contains mpxj.jar and lib/
CP="$MPXJ/mpxj.jar:$MPXJ/lib/*"
$JAVA_HOME/bin/javac -cp "$CP" -d out Analyze.java RoundTrip.java
$JAVA_HOME/bin/java  -cp "out:$CP" Analyze   ../../samples/ProjectGrindu2026_10_ver1.mpp
$JAVA_HOME/bin/java  -cp "out:$CP" RoundTrip ../../samples/ProjectGrindu2026_10_ver1.mpp /tmp/roundtrip.xml
```

`Analyze` prints project properties, task/dependency/resource/calendar statistics,
populated fields, custom fields and the view/table inventory.
`RoundTrip` writes the file as MSPDI XML with MPXJ, reads it back and compares tasks,
dates, baselines, durations and links.
